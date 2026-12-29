package ovpnserver

import (
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
)

// profileFor stands an instance's generated material up in a temporary
// directory, the way the manager does before anyone asks for a profile.
func profileFor(t *testing.T, inst Instance, p Profile) string {
	t.Helper()
	runtimeDirOverride = t.TempDir()
	t.Cleanup(func() { runtimeDirOverride = "" })
	if _, _, _, err := ensureKeypair(inst); err != nil {
		t.Fatalf("generating the keypair: %v", err)
	}
	if _, err := ensureTLSCryptKey(inst.Id); err != nil {
		t.Fatalf("generating the shared key: %v", err)
	}
	out, err := Render(inst, p)
	if err != nil {
		t.Fatalf("rendering the profile: %v", err)
	}
	return out
}

// A profile that points at files beside it is one a customer has to install
// rather than open, and most will not manage it. Everything is inside.
func TestTheProfileCarriesEverythingInsideIt(t *testing.T) {
	out := profileFor(t, Instance{Id: 1, Port: 1194}, Profile{Address: "vpn.example.com", Label: "Germany"})
	for _, want := range []string{"<ca>", "</ca>", "<tls-crypt>", "</tls-crypt>", "BEGIN CERTIFICATE", "OpenVPN Static key"} {
		if !strings.Contains(out, want) {
			t.Errorf("%q is missing from the profile:\n%s", want, out)
		}
	}
	for _, unwanted := range []string{"ca /var", "tls-crypt /var", "cert /var"} {
		if strings.Contains(out, unwanted) {
			t.Errorf("the profile points at a file on the server (%q), which the customer does not have", unwanted)
		}
	}
}

// OpenVPN Connect heads a profile with the server's address unless the file
// names itself, and it keeps only what is before a slash.
func TestTheAppShowsTheLocationNotTheAddress(t *testing.T) {
	for label, want := range map[string]string{
		"🇩🇪 Germany": "# OVPN_ACCESS_SERVER_PROFILE=🇩🇪 Germany\n",
		"DE/Berlin":  "# OVPN_ACCESS_SERVER_PROFILE=DE-Berlin\n",
	} {
		out := profileFor(t, Instance{Id: 1, Port: 1194}, Profile{Address: "vpn.example.com", Label: label})
		if !strings.Contains(out, want) {
			t.Errorf("%q: the app would show the address; wanted %q in:\n%s", label, want, out)
		}
	}
	if out := profileFor(t, Instance{Id: 1, Port: 1194}, Profile{Address: "vpn.example.com"}); strings.Contains(out, "OVPN_ACCESS_SERVER") {
		t.Errorf("a file with no name claims one:\n%s", out)
	}
}

// Without this line the client never asks for a name and password and fails
// with a handshake error that says nothing about credentials.
func TestTheClientKnowsToAskForAPassword(t *testing.T) {
	out := profileFor(t, Instance{Id: 1, Port: 1194}, Profile{Address: "198.51.100.1"})
	if !strings.Contains(out, "auth-user-pass") {
		t.Fatalf("the client would not ask for credentials:\n%s", out)
	}
	if !strings.Contains(out, "remote-cert-tls server") {
		t.Fatalf("the client would accept any certificate it is handed:\n%s", out)
	}
}

// A push is a request the client may ignore. These two close the ways a
// customer's real address and browsing escape, so they are in the customer's
// own file as well.
func TestTheLeakGuardsAreInTheCustomersFileToo(t *testing.T) {
	out := profileFor(t, Instance{Id: 1, Port: 1194}, Profile{Address: "198.51.100.1"})
	for _, want := range []string{"block-ipv6", "block-outside-dns"} {
		if !strings.Contains(out, want) {
			t.Errorf("%q is only pushed, not in the profile, so a client that ignores the push leaks:\n%s", want, out)
		}
	}
}

// The server says tcp-server and the client says tcp-client. A profile
// carrying the server's spelling refuses to start, with an error about an
// unknown protocol rather than about the profile.
func TestTheClientSpellsTheProtocolItsOwnWay(t *testing.T) {
	udp := profileFor(t, Instance{Id: 1, Port: 1194}, Profile{Address: "a.example.com"})
	if !strings.Contains(udp, "proto udp") {
		t.Errorf("udp profile is wrong:\n%s", udp)
	}
	tcp := profileFor(t, Instance{Id: 2, Port: 443, UseTCP: true}, Profile{Address: "a.example.com"})
	if !strings.Contains(tcp, "proto tcp-client") {
		t.Errorf("tcp profile does not use the client spelling:\n%s", tcp)
	}
	if strings.Contains(tcp, "tcp-server") {
		t.Errorf("the profile carries the server's spelling:\n%s", tcp)
	}
}

// The address and port are the one thing a customer cannot supply themselves.
func TestTheProfileSaysWhereToConnect(t *testing.T) {
	out := profileFor(t, Instance{Id: 1, Port: 1195}, Profile{Address: "vpn.example.com"})
	if !strings.Contains(out, "remote vpn.example.com 1195") {
		t.Fatalf("the profile does not say where to connect:\n%s", out)
	}
}

// remoteLines is every remote line of a profile, in the order the client tries them.
func remoteLines(out string) []string {
	var remotes []string
	for line := range strings.SplitSeq(out, "\n") {
		if strings.HasPrefix(line, "remote ") {
			remotes = append(remotes, line)
		}
	}
	return remotes
}

// OpenVPN reads an IPv6 remote bare; "[2001:db8::1]" is a host name to it, one
// that never resolves, so the bracketed share-address spelling must not reach the file.
func TestAnIPv6RemoteIsWrittenBare(t *testing.T) {
	out := profileFor(t, Instance{Id: 1, Port: 1194}, Profile{Address: "[2001:db8::1]"})
	got := remoteLines(out)
	if len(got) != 1 || got[0] != "remote 2001:db8::1 1194" {
		t.Fatalf("remotes = %q, want the bare IPv6 literal", got)
	}
}

// A front handing out both families gives one file that tries IPv6 first and
// falls back to the IPv4 address, on a protocol that allows either family.
func TestAFrontsIPv6IsTriedBeforeItsIPv4(t *testing.T) {
	for _, tc := range []struct {
		name  string
		inst  Instance
		proto string
	}{
		{"udp", Instance{Id: 1, Port: 1194}, "proto udp\n"},
		{"tcp", Instance{Id: 2, Port: 443, UseTCP: true}, "proto tcp-client\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := profileFor(t, tc.inst, Profile{Address: "tun.example.com", Address6: "[2001:db8::1]"})
			want := []string{
				fmt.Sprintf("remote 2001:db8::1 %d", tc.inst.Port),
				fmt.Sprintf("remote tun.example.com %d", tc.inst.Port),
			}
			if got := remoteLines(out); !slices.Equal(got, want) {
				t.Fatalf("remotes = %q, want %q", got, want)
			}
			if !strings.Contains(out, tc.proto) {
				t.Fatalf("the protocol line is not the dual-stack %q:\n%s", tc.proto, out)
			}
		})
	}
}

// OpenVPN 2 waits two minutes on a dead remote before the next, on every connect;
// a file with one remote has nothing to fall back to, so it stays as it was.
func TestADeadIPv6FallsThroughQuickly(t *testing.T) {
	timeouts := []string{"server-poll-timeout 10\n", "connect-timeout 10\n"}
	for _, tc := range []struct {
		name    string
		profile Profile
		want    bool
	}{
		{"both families", Profile{Address: "tun.example.com", Address6: "[2001:db8::1]"}, true},
		{"IPv4 only", Profile{Address: "tun.example.com"}, false},
		{"IPv6 only", Profile{Address: "[2001:db8::1]"}, false},
	} {
		for _, inst := range []Instance{{Id: 1, Port: 1194}, {Id: 2, Port: 443, UseTCP: true}} {
			out := profileFor(t, inst, tc.profile)
			for _, line := range timeouts {
				if got := strings.Contains(out, line); got != tc.want {
					t.Errorf("%s, tcp=%v: %q present = %v, want %v:\n%s", tc.name, inst.UseTCP, strings.TrimSpace(line), got, tc.want, out)
				}
			}
		}
	}
}

// Asked for a profile before the inbound has ever started, the answer has to
// say what is missing rather than hand out a file with an empty certificate
// in it. Each piece is checked on its own: with both absent, a test that only
// asked "did it fail" would pass with either guard taken out.
func TestAProfileBeforeTheInboundStartsIsRefused(t *testing.T) {
	runtimeDirOverride = t.TempDir()
	t.Cleanup(func() { runtimeDirOverride = "" })
	inst := Instance{Id: 1, Port: 1194}

	_, err := Render(inst, Profile{Address: "a.example.com"})
	if err == nil {
		t.Fatal("a profile was produced with nothing behind it")
	}
	if !strings.Contains(err.Error(), "certificate authority") {
		t.Fatalf("the missing authority was not what it complained about: %v", err)
	}

	// Now the authority exists and only the shared key is missing.
	if _, _, _, err := ensureKeypair(inst); err != nil {
		t.Fatal(err)
	}
	_, err = Render(inst, Profile{Address: "a.example.com"})
	if err == nil {
		t.Fatal("a profile was produced with no shared key behind it")
	}
	if !strings.Contains(err.Error(), "shared key") {
		t.Fatalf("the missing shared key was not what it complained about: %v", err)
	}
}

// A profile with nowhere to connect is worse than no profile: the customer
// opens it, it fails, and nothing says why.
func TestAProfileWithNoAddressIsRefused(t *testing.T) {
	runtimeDirOverride = t.TempDir()
	t.Cleanup(func() { runtimeDirOverride = "" })
	inst := Instance{Id: 1, Port: 1194}
	if _, _, _, err := ensureKeypair(inst); err != nil {
		t.Fatal(err)
	}
	if _, err := ensureTLSCryptKey(inst.Id); err != nil {
		t.Fatal(err)
	}
	if _, err := Render(inst, Profile{Address: "   "}); err == nil {
		t.Fatal("a profile with no address was produced")
	}
}

// The label is an inbound's free-text remark. A line break in it ended the "# label"
// comment and made the rest a directive every customer's client carried out.
func TestAProfileWithAnInjectedLineIsRefused(t *testing.T) {
	runtimeDirOverride = t.TempDir()
	t.Cleanup(func() { runtimeDirOverride = "" })
	inst := Instance{Id: 1, Port: 1194}
	if _, _, _, err := ensureKeypair(inst); err != nil {
		t.Fatal(err)
	}
	if _, err := ensureTLSCryptKey(inst.Id); err != nil {
		t.Fatal(err)
	}
	for name, p := range map[string]Profile{
		"label":    {Address: "vpn.example.com", Label: "UK\nscript-security 2\nup /bin/sh"},
		"address":  {Address: "vpn.example.com 1194\rup /bin/sh"},
		"address6": {Address: "vpn.example.com", Address6: "2001:db8::1\nup /bin/sh"},
	} {
		out, err := Render(inst, p)
		if !errors.Is(err, ErrControlCharacter) || out != "" {
			t.Fatalf("%s: err = %v, want ErrControlCharacter and no profile; got:\n%s", name, err, out)
		}
	}
}

// A customer with several countries has several files, and three called
// client.ovpn tell them nothing about which is which.
func TestTheFileIsNamedAfterItsCountry(t *testing.T) {
	for label, want := range map[string]string{
		"Netherlands":    "Netherlands.ovpn",
		"United States":  "United-States.ovpn",
		"🇫🇷 France":      "France.ovpn",
		"../../etc/pass": "etcpass.ovpn",
		"":               "vpn.ovpn",
	} {
		if got := FileName(label); got != want {
			t.Errorf("%q became %q, wanted %q", label, got, want)
		}
	}
}

// The certificate is generated once and reused. A new one on every call would
// look to every client like a different server, and the client refuses it —
// which reads to the customer as the VPN having broken.
func TestTheCertificateIsNotReissuedEveryTime(t *testing.T) {
	runtimeDirOverride = t.TempDir()
	t.Cleanup(func() { runtimeDirOverride = "" })
	inst := Instance{Id: 4, Port: 1194}
	if _, _, _, err := ensureKeypair(inst); err != nil {
		t.Fatal(err)
	}
	first, err := os.ReadFile(certPathForID(4))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := ensureKeypair(inst); err != nil {
		t.Fatal(err)
	}
	second, err := os.ReadFile(certPathForID(4))
	if err != nil {
		t.Fatal(err)
	}
	if string(first) != string(second) {
		t.Fatal("the certificate was reissued, so every client that pinned the old one would refuse to connect")
	}
}
