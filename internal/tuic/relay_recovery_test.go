package tuic

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mhsanaei/3x-ui/v3/internal/logger"

	serverquic "github.com/apernet/quic-go"
	clientquic "github.com/quic-go/quic-go"
)

func audit3SendPacket(t *testing.T, c *clientquic.Conn, mode uint8, assoc, pkt uint16, payload string) {
	t.Helper()
	var b bytes.Buffer
	if err := WritePacket(&b, assoc, pkt, 1, 0, &Address{Type: AddrTypeIPv4, IP: net.IPv4(8, 8, 8, 8), Port: 53}, []byte(payload)); err != nil {
		t.Fatal(err)
	}
	if mode == packetTransportDatagram {
		if err := c.SendDatagram(b.Bytes()); err != nil {
			t.Fatal(err)
		}
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	s, err := c.OpenUniStreamSync(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Write(b.Bytes()); err != nil {
		t.Fatal(err)
	}
	_ = s.Close()
}

func audit3ReceivePacket(c *clientquic.Conn, mode uint8, duration time.Duration) (*PacketHeader, []byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), duration)
	defer cancel()
	var r io.Reader
	if mode == packetTransportDatagram {
		b, err := c.ReceiveDatagram(ctx)
		if err != nil {
			return nil, nil, err
		}
		r = bytes.NewReader(b)
	} else {
		s, err := c.AcceptUniStream(ctx)
		if err != nil {
			return nil, nil, err
		}
		defer s.CancelRead(0)
		_ = s.SetReadDeadline(time.Now().Add(duration))
		r = s
	}
	if _, _, err := ReadCommand(r); err != nil {
		return nil, nil, err
	}
	h, err := ReadPacketHeader(r)
	if err != nil {
		return nil, nil, err
	}
	p, err := readPacketPayload(r, h)
	return h, p, err
}

func TestAudit3UDPAssociationMustRecoverAfterBridgeReadFailure(t *testing.T) {
	for _, mode := range []uint8{packetTransportDatagram, packetTransportStream} {
		name := "datagram"
		if mode == packetTransportStream {
			name = "stream"
		}
		t.Run(name, func(t *testing.T) {
			relay := startFakeRelay(t, "audit3-recovery@x")
			s, c, id, _ := startLifecycleTestServer(t, relay.addr(), "audit3-recovery@x")
			_, user := authenticatedServerConnection(t, s, id)
			audit3SendPacket(t, c, mode, 42131, 1, "before")
			if _, p, err := audit3ReceivePacket(c, mode, time.Second); err != nil || string(p) != "before" {
				t.Fatalf("initial echo %q %v", p, err)
			}

			// The log buffer outlives a run: a tag from an earlier -count pass must not match.
			tag := fmt.Sprintf("recovery-%s-%d", name, time.Now().UnixNano())
			s.UpdateRuntimeSettings(tag, "bbr", "warn")
			relay.dropUDPSessions()
			deadline := time.Now().Add(2 * time.Second)
			for {
				found := false
				for _, line := range logger.GetLogs(10000, "DEBUG") {
					if strings.Contains(line, tag) && strings.Contains(line, "UDP relay receive failed") {
						found = true
						break
					}
				}
				if found {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("closed relay session did not terminate the response reader")
				}
				time.Sleep(time.Millisecond)
			}
			audit3SendPacket(t, c, mode, 42131, 3, "after")
			_, payload, oldErr := audit3ReceivePacket(c, mode, 300*time.Millisecond)
			// A different association proves QUIC, the relay, and both transport modes remain functional.
			audit3SendPacket(t, c, mode, 42132, 4, "fresh")
			h, p, newErr := audit3ReceivePacket(c, mode, time.Second)
			if newErr != nil || h.AssocID != 42132 || string(p) != "fresh" {
				t.Fatalf("fresh association probe %v %q %v", h, p, newErr)
			}
			if oldErr != nil || string(payload) != "after" {
				t.Fatalf("retained association became receive blackhole after read failure: response %q err=%v; fresh association works; user up=%d down=%d", payload, oldErr, user.Traffic.BytesUp.Load(), user.Traffic.BytesDown.Load())
			}
		})
	}
}

// A client may stop a response stream once it has read it, before the server has
// closed it (the order CI met); a packet split over streams must still arrive whole.
func TestClientStoppingAReadFragmentStillGetsTheRestOfThePacket(t *testing.T) {
	relayAddr := startFakeRelay(t, "stopped-fragment@x").addr()
	var held, stopLanded atomic.Bool
	s, c, id, _ := startLifecycleTestServerWith(t, relayAddr, "stopped-fragment@x", lifecycleSetup{
		instance: func(inst *Instance) { inst.MaxUdpRelayPacketSize = 2 * maxStreamFragmentSize },
		// The first fragment's stream stays unclosed until the client's STOP_SENDING lands.
		server: func(s *Server) {
			s.afterStreamFragmentWrite = func(stream *serverquic.SendStream) {
				if held.Swap(true) {
					return
				}
				select {
				case <-stream.Context().Done():
					stopLanded.Store(true)
				case <-time.After(2 * time.Second):
				}
			}
		},
	})
	conn, _ := authenticatedServerConnection(t, s, id)

	payload := strings.Repeat("y", maxStreamFragmentSize) + "tail"
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	// Xray's own packets fit one fragment, so the two-fragment response is sent directly.
	sent := make(chan error, 1)
	go func() {
		from := &Address{Type: AddrTypeIPv4, IP: net.IPv4(8, 8, 8, 8), Port: 53}
		sent <- s.sendUDPPacketFragments(ctx, conn, 42151, 1, from, []byte(payload), packetTransportStream)
	}()
	var got []byte
	for frag := range 2 {
		stream, err := c.AcceptUniStream(ctx)
		if err != nil {
			t.Fatalf("fragment %d of 2 never arrived: %v", frag, err)
		}
		if _, command, err := ReadCommand(stream); err != nil || command != CmdPacket {
			t.Fatalf("fragment %d command=%d err=%v", frag, command, err)
		}
		h, err := ReadPacketHeader(stream)
		if err != nil || h.FragTotal != 2 || int(h.FragID) != frag {
			t.Fatalf("fragment %d header %+v err=%v", frag, h, err)
		}
		p, err := readPacketPayload(stream, h)
		if err != nil {
			t.Fatalf("fragment %d payload: %v", frag, err)
		}
		got = append(got, p...)
		stream.CancelRead(0)
	}
	if err := <-sent; err != nil {
		t.Fatalf("a stopped stream failed the whole packet: %v", err)
	}
	if !stopLanded.Load() {
		t.Fatal("the client's stop reached the first stream only after its close; the order under test never happened")
	}
	if string(got) != payload {
		t.Fatalf("reassembled %d bytes, want the %d sent", len(got), len(payload))
	}
}

// audit3EchoOn sends payload over send until its echo returns over want. A
// datagram either way may be lost, so a silent try is resent; an echo on the
// other transport is the failure under test and is never retried.
func audit3EchoOn(t *testing.T, c *clientquic.Conn, send, want uint8, pkt uint16, payload string) {
	t.Helper()
	for try := range uint16(5) {
		audit3SendPacket(t, c, send, 43221, pkt+try, payload)
		if _, p, err := audit3ReceivePacket(c, want, time.Second); err == nil {
			if string(p) != payload {
				t.Fatalf("the echo on transport %d carried %q, want %q", want, p, payload)
			}
			return
		}
		if _, p, err := audit3ReceivePacket(c, 1-want, 50*time.Millisecond); err == nil {
			t.Fatalf("the echo of %q came back on transport %d instead of %d: %q", payload, 1-want, want, p)
		}
	}
	t.Fatalf("no echo of %q on transport %d after 5 sends", payload, want)
}

func TestAudit3FirstTransportReturnsPositiveEchoAfterOppositeModePacket(t *testing.T) {
	for _, first := range []uint8{packetTransportDatagram, packetTransportStream} {
		name := "datagram-first"
		if first == packetTransportStream {
			name = "stream-first"
		}
		t.Run(name, func(t *testing.T) {
			relayAddr := startFakeRelay(t, "audit3-first-mode@x").addr()
			_, c, _, _ := startLifecycleTestServer(t, relayAddr, "audit3-first-mode@x")
			audit3EchoOn(t, c, first, first, 1, "first")
			audit3EchoOn(t, c, 1-first, first, 10, "opposite")
		})
	}
}

func TestPeerStoppingOneResponseStreamKeepsItsUDPAssociation(t *testing.T) {
	relayAddr := startFakeRelay(t, "stopped-stream@x").addr()
	// A stream window far below the response holds the server in Write until the stop arrives.
	_, c, _, _ := startLifecycleTestServerWith(t, relayAddr, "stopped-stream@x", lifecycleSetup{
		client: &clientquic.Config{EnableDatagrams: true, InitialStreamReceiveWindow: 16, MaxStreamReceiveWindow: 16},
	})
	audit3SendPacket(t, c, packetTransportStream, 43301, 1, strings.Repeat("x", 1500))
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	response, err := c.AcceptUniStream(ctx)
	if err != nil {
		t.Fatalf("no response stream for the first packet: %v", err)
	}
	response.CancelRead(0)

	audit3SendPacket(t, c, packetTransportDatagram, 43301, 2, "next")
	if _, p, err := audit3ReceivePacket(c, packetTransportStream, 2*time.Second); err != nil || string(p) != "next" {
		t.Fatalf("stopping one response stream ended its whole association: %q %v", p, err)
	}
}

func TestUDPReaderCleanupCannotDeleteReplacementAssociation(t *testing.T) {
	registry := newUdpAssociationRegistry(1500)
	header := &PacketHeader{AssocID: 7, FragTotal: 1, Size: 1, Addr: &Address{Type: AddrTypeIPv4, IP: net.IPv4(1, 1, 1, 1), Port: 53}}
	old, _, _, complete := registry.feed(packetTransportDatagram, header, []byte("a"))
	if !complete {
		t.Fatal("first packet incomplete")
	}
	registry.dissociate(7)
	replacement, _, _, complete := registry.feed(packetTransportStream, header, []byte("b"))
	if !complete || replacement == old {
		t.Fatal("association generation was reused")
	}
	registry.release(7, old)
	if !registry.touch(7, replacement, time.Now()) {
		t.Fatal("late reader cleanup deleted the new association")
	}
	registry.release(7, replacement)
	if registry.touch(7, replacement, time.Now()) {
		t.Fatal("current reader cleanup retained dead association")
	}
}
