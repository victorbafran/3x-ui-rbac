package service

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	gotls "crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/xtls/xray-core/transport/internet/tls"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
)

// testCA issues certificates the way Let's Encrypt does: a chain file with the issuer behind the leaf.
type testCA struct {
	cert *x509.Certificate
	key  *ecdsa.PrivateKey
}

var testSerial int64

func newTestCA(t *testing.T) testCA {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	testSerial++
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(testSerial), Subject: pkix.Name{CommonName: "test issuer"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
		IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	return testCA{cert, key}
}

// renew writes a fresh certificate for name to path and returns what a server would present.
func (ca testCA) renew(t *testing.T, path, name string) gotls.Certificate {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	testSerial++
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(testSerial), Subject: pkix.Name{CommonName: name}, DNSNames: []string{name},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, ca.cert, &key.PublicKey, ca.key)
	if err != nil {
		t.Fatal(err)
	}
	var file []byte
	for _, b := range [][]byte{der, ca.cert.Raw} {
		file = append(file, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: b})...)
	}
	if err := os.WriteFile(path, file, 0o600); err != nil {
		t.Fatal(err)
	}
	return gotls.Certificate{Certificate: [][]byte{der, ca.cert.Raw}, PrivateKey: key}
}

func leafPin(t *testing.T, c gotls.Certificate) string {
	t.Helper()
	leaf, err := x509.ParseCertificate(c.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	return certHash(leaf)
}

func seedPinned(t *testing.T, tag, certFile, sni, name string, pins []string, extra map[string]any) int {
	t.Helper()
	stream := map[string]any{
		"network": "tcp", "security": "tls",
		"tlsSettings": map[string]any{
			"serverName":   sni,
			"certificates": []any{map[string]any{"certificateFile": certFile, "keyFile": "k", "usage": "encipherment"}},
			"settings":     map[string]any{"fingerprint": "chrome", "pinnedPeerCertSha256": pins, "verifyPeerCertByName": name},
		},
	}
	for k, v := range extra {
		stream[k] = v
	}
	raw, err := json.Marshal(stream)
	if err != nil {
		t.Fatal(err)
	}
	testSerial++
	ib := model.Inbound{Tag: tag, Port: 20000 + int(testSerial), Protocol: model.VLESS, Enable: true, Settings: `{"clients":[]}`, StreamSettings: string(raw)}
	if err := database.GetDB().Create(&ib).Error; err != nil {
		t.Fatal(err)
	}
	return ib.Id
}

func syncPins(t *testing.T) {
	t.Helper()
	if err := new(CertPinService).Sync(); err != nil {
		t.Fatal(err)
	}
}

func streamOf(t *testing.T, id int) map[string]any {
	t.Helper()
	var ib model.Inbound
	if err := database.GetDB().First(&ib, id).Error; err != nil {
		t.Fatal(err)
	}
	stream := map[string]any{}
	if err := json.Unmarshal([]byte(ib.StreamSettings), &stream); err != nil {
		t.Fatal(err)
	}
	return stream
}

func clientOf(t *testing.T, id int) (pins []string, name string) {
	t.Helper()
	client := streamOf(t, id)["tlsSettings"].(map[string]any)["settings"].(map[string]any)
	name, _ = client["verifyPeerCertByName"].(string)
	return pinList(client), name
}

// dial is a customer's xray meeting the server with what their link says.
func dial(t *testing.T, server gotls.Certificate, sni, name string, pins []string) error {
	t.Helper()
	cfg := &tls.Config{ServerName: sni}
	for _, p := range pins {
		raw, err := hex.DecodeString(p)
		if err != nil {
			t.Fatal(err)
		}
		cfg.PinnedPeerCertSha256 = append(cfg.PinnedPeerCertSha256, raw)
	}
	if name != "" {
		cfg.VerifyPeerCertByName = strings.Split(name, ",")
	}
	near, far := net.Pipe()
	defer near.Close()
	defer far.Close()
	go func() { _ = gotls.Server(far, &gotls.Config{Certificates: []gotls.Certificate{server}}).Handshake() }()
	_ = near.SetDeadline(time.Now().Add(5 * time.Second))
	return gotls.Client(near, cfg.GetTLSConfig()).Handshake()
}

// The outage of 2026-12-24: a borrowed SNI, a verify name that is not the
// certificate's, and a renewal. A subscription refreshed after it has to work, and
// links handed out from then on have to outlive the renewal after that.
func TestARenewedCertificateReachesTheShareLinks(t *testing.T) {
	setupRelayDB(t)
	ca, path := newTestCA(t), filepath.Join(t.TempDir(), "fullchain.pem")
	first := ca.renew(t, path, "ger.example.ir")
	issuer := certHash(ca.cert)
	id := seedPinned(t, "in-8443", path, "www.chatgpt.com", "www.irani.ir", []string{leafPin(t, first), issuer}, nil)
	syncPins(t)
	pins, name := clientOf(t, id)
	if !slices.Equal(pins, []string{leafPin(t, first), issuer}) {
		t.Fatalf("pins changed with no renewal: %v", pins)
	}
	if name != "www.irani.ir,ger.example.ir" {
		t.Fatalf("verify name = %q, want the certificate's own name added", name)
	}

	second := ca.renew(t, path, "ger.example.ir")
	if err := dial(t, second, "www.chatgpt.com", "www.irani.ir", pins); err == nil {
		t.Fatal("the link as it was before the fix was accepted, so this test proves nothing")
	}
	if err := dial(t, second, "www.chatgpt.com", name, pins); err != nil {
		t.Fatalf("a link handed out before the renewal is refused after it: %v", err)
	}
	syncPins(t)
	pins, name = clientOf(t, id)
	if !slices.Equal(pins, []string{leafPin(t, second), leafPin(t, first), issuer}) {
		t.Fatalf("pins = %v, want the new certificate, the one it replaced, and the issuer", pins)
	}
	if err := dial(t, second, "www.chatgpt.com", "www.irani.ir", pins); err != nil {
		t.Fatalf("the new pin alone does not carry the link: %v", err)
	}
	if err := dial(t, first, "www.chatgpt.com", name, pins); err != nil {
		t.Fatalf("a refreshed link is refused while xray still serves the old certificate: %v", err)
	}

	third := ca.renew(t, path, "ger.example.ir")
	syncPins(t)
	if pins, _ = clientOf(t, id); !slices.Equal(pins, []string{leafPin(t, third), leafPin(t, second), issuer}) {
		t.Fatalf("pins = %v; the list has to stay bounded", pins)
	}
}

func TestPinsAlreadyStaleBeforeTheRecordAreRepaired(t *testing.T) {
	setupRelayDB(t)
	ca, path := newTestCA(t), filepath.Join(t.TempDir(), "fullchain.pem")
	gone := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	now := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	issuer := certHash(ca.cert)
	stale := seedPinned(t, "stale", path, "ger.example.ir", "", []string{gone, issuer}, nil)
	elsewhere := strings.Repeat("ab", 32)
	foreign := seedPinned(t, "foreign", path, "cdn.example.com", "", []string{elsewhere}, nil)
	issuerOnly := seedPinned(t, "issuer-only", path, "ger.example.ir", "", []string{issuer}, nil)
	syncPins(t)
	if pins, _ := clientOf(t, stale); !slices.Equal(pins, []string{now, gone, issuer}) {
		t.Fatalf("stale pins = %v", pins)
	}
	if pins, _ := clientOf(t, foreign); !slices.Equal(pins, []string{elsewhere}) {
		t.Fatalf("a pin for some other server was touched: %v", pins)
	}
	if pins, _ := clientOf(t, issuerOnly); !slices.Equal(pins, []string{issuer}) {
		t.Fatalf("a list that pins only the issuer was touched: %v", pins)
	}
}

func TestHostAndProxyPinsFollowTheCertificateToo(t *testing.T) {
	setupRelayDB(t)
	ca, path := newTestCA(t), filepath.Join(t.TempDir(), "fullchain.pem")
	first := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	other := strings.Repeat("cd", 32)
	colons := strings.ToUpper(first[:2])
	for i := 2; i < len(first); i += 2 {
		colons += ":" + strings.ToUpper(first[i:i+2])
	}
	id := seedPinned(t, "in", path, "ger.example.ir", "", []string{first}, map[string]any{
		"externalProxy": []any{
			map[string]any{"dest": "a.example.ir", "port": 443, "pinnedPeerCertSha256": []string{colons}},
			map[string]any{"dest": "b.example.ir", "port": 443, "pinnedPeerCertSha256": []string{other}},
		},
	})
	h := model.Host{InboundId: id, Remark: "front", GroupId: "g", Address: "x.example.ir", PinnedPeerCertSha256: []string{first}}
	if err := database.GetDB().Create(&h).Error; err != nil {
		t.Fatal(err)
	}
	syncPins(t)
	second := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	syncPins(t)

	if err := database.GetDB().First(&h, h.Id).Error; err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(h.PinnedPeerCertSha256, []string{second, first}) || h.Address != "x.example.ir" {
		t.Fatalf("host = %+v", h)
	}
	proxies := streamOf(t, id)["externalProxy"].([]any)
	if pins := pinList(proxies[0].(map[string]any)); !slices.Equal(pins, []string{second, colons}) {
		t.Fatalf("a proxy pinned in openssl's form = %v", pins)
	}
	if pins := pinList(proxies[1].(map[string]any)); !slices.Equal(pins, []string{other}) {
		t.Fatalf("a proxy with another certificate was touched: %v", pins)
	}
	// A list that never named the issuer pins the certificate alone on purpose.
	if pins, _ := clientOf(t, id); !slices.Equal(pins, []string{second, first}) {
		t.Fatalf("inbound pins = %v", pins)
	}
}

func TestTheVerifyNameIsAddedOnlyWhereItCannotCostAnyone(t *testing.T) {
	setupRelayDB(t)
	ca, path := newTestCA(t), filepath.Join(t.TempDir(), "fullchain.pem")
	leaf := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	issuer := certHash(ca.cert)
	both := []string{leaf, issuer}
	want := map[string]struct {
		id   int
		name string
	}{
		"borrowed sni":          {seedPinned(t, "a", path, "www.bing.com", "", both, nil), "ger.example.ir"},
		"own sni":               {seedPinned(t, "b", path, "ger.example.ir", "", both, nil), ""},
		"name already right":    {seedPinned(t, "c", path, "www.bing.com", "ger.example.ir", both, nil), "ger.example.ir"},
		"no issuer pinned":      {seedPinned(t, "d", path, "www.bing.com", "", []string{leaf}, nil), ""},
		"host with its own sni": {seedPinned(t, "e", path, "www.bing.com", "", both, nil), ""},
		"proxy with its own sni": {seedPinned(t, "f", path, "www.bing.com", "", both, map[string]any{
			"externalProxy": []any{map[string]any{"dest": "cdn", "sni": "cdn.example.com"}},
		}), ""},
	}
	h := model.Host{InboundId: want["host with its own sni"].id, Remark: "cdn", GroupId: "g", Sni: "cdn.example.com"}
	if err := database.GetDB().Create(&h).Error; err != nil {
		t.Fatal(err)
	}
	syncPins(t)
	for what, w := range want {
		if _, name := clientOf(t, w.id); name != w.name {
			t.Errorf("%s: verify name = %q, want %q", what, name, w.name)
		}
	}
}

func TestANodesInboundIsLeftToTheNode(t *testing.T) {
	setupRelayDB(t)
	ca, path := newTestCA(t), filepath.Join(t.TempDir(), "fullchain.pem")
	gone := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	ca.renew(t, path, "ger.example.ir")
	id := seedPinned(t, "node", path, "ger.example.ir", "", []string{gone, certHash(ca.cert)}, nil)
	if err := database.GetDB().Model(&model.Inbound{}).Where("id = ?", id).Update("node_id", 3).Error; err != nil {
		t.Fatal(err)
	}
	syncPins(t)
	if pins, _ := clientOf(t, id); pins[0] != gone {
		t.Fatalf("the master rewrote a node's pins from a file of its own: %v", pins)
	}
}

// A file caught half written must not be taken for a renewal, nor forgotten.
func TestAnUnreadableFileKeepsWhatIsKnown(t *testing.T) {
	setupRelayDB(t)
	ca, path := newTestCA(t), filepath.Join(t.TempDir(), "fullchain.pem")
	first := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	id := seedPinned(t, "in", path, "ger.example.ir", "", []string{first}, nil)
	syncPins(t)
	if err := os.WriteFile(path, []byte("half"), 0o600); err != nil {
		t.Fatal(err)
	}
	syncPins(t)
	if pins, _ := clientOf(t, id); !slices.Equal(pins, []string{first}) {
		t.Fatalf("pins = %v", pins)
	}
	second := leafPin(t, ca.renew(t, path, "ger.example.ir"))
	syncPins(t)
	if pins, _ := clientOf(t, id); !slices.Equal(pins, []string{second, first}) {
		t.Fatalf("the renewal after a broken read was missed: %v", pins)
	}
}

// Let's Encrypt changes issuers. The new one has to join the list, or the renewal
// after it finds nothing pinned that a client can go by.
func TestANewIssuerJoinsThePins(t *testing.T) {
	setupRelayDB(t)
	before, after, path := newTestCA(t), newTestCA(t), filepath.Join(t.TempDir(), "fullchain.pem")
	first := leafPin(t, before.renew(t, path, "ger.example.ir"))
	id := seedPinned(t, "in", path, "www.bing.com", "", []string{first, certHash(before.cert)}, nil)
	syncPins(t)
	after.renew(t, path, "ger.example.ir")
	syncPins(t)
	pins, name := clientOf(t, id)
	if err := dial(t, after.renew(t, path, "ger.example.ir"), "www.bing.com", name, pins); err != nil {
		t.Fatalf("the renewal after the issuer changed is refused: %v; pins %v", err, pins)
	}
}
