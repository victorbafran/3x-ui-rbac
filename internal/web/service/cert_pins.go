package service

import (
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"sync"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/logger"
	"github.com/mhsanaei/3x-ui/v3/internal/util/certreload"
	"github.com/mhsanaei/3x-ui/v3/internal/web/runtime"

	"gorm.io/gorm"
)

// certPinsKey is the settings row remembering which certificates each file has held.
const certPinsKey = "certPins"

func init() { defaultValueMap[certPinsKey] = "" }

// maxPastPins bounds how many earlier certificates and issuers a file is remembered by.
const maxPastPins = 8

var certPinsMu sync.Mutex

// CertPinService keeps the certificate pins in share links true. A link pins the
// certificate by its hash, which is plain text in the inbound: a renewal replaces
// the file, the hash stays, and every client then refuses the server.
type CertPinService struct {
	settingService SettingService
}

// certPins is what one certificate file holds now and held before, as hex hashes.
type certPins struct {
	Leaf string   `json:"leaf"`
	CAs  []string `json:"cas,omitempty"`
	Past []string `json:"past,omitempty"` // earlier leaves, newest first
	// PastCAs are issuers of the earlier leaves; seeing one marks a pin list as
	// made from this file.
	PastCAs []string `json:"pastCas,omitempty"`
}

// Sync brings the pins of every inbound, host and external proxy in line with the
// certificate files as they are now, whoever renewed them.
func (s *CertPinService) Sync() error {
	certPinsMu.Lock()
	defer certPinsMu.Unlock()

	stored, err := s.settingService.getString(certPinsKey)
	if err != nil {
		return err
	}
	files := map[string]*certPins{}
	if stored != "" {
		if err := json.Unmarshal([]byte(stored), &files); err != nil {
			logger.Warning("certificate pins: starting over, the record does not parse:", err)
			files = map[string]*certPins{}
		}
	}

	var inbounds []model.Inbound
	if err := database.GetDB().Select("id", "tag", "node_id", "stream_settings").Find(&inbounds).Error; err != nil {
		return err
	}
	for i := range inbounds {
		for _, path := range localServerCerts(&inbounds[i]) {
			// A file that will not read, one being replaced for example, keeps
			// what is known of it until the next run.
			if raw, err := os.ReadFile(path); err == nil {
				if chain, err := parseCertChain(raw); err == nil {
					files[path] = files[path].now(chain)
				}
			}
		}
	}
	if len(files) == 0 {
		return nil
	}

	var changed []string
	err = runSerializedTx(func(tx *gorm.DB) error {
		changed = nil
		var hosts []model.Host
		if err := tx.Find(&hosts).Error; err != nil {
			return err
		}
		otherSni := map[int]bool{}
		for i := range hosts {
			h := &hosts[i]
			if h.Sni != "" || len(h.Snis) > 0 || h.OverrideSniFromAddress || h.KeepSniBlank {
				otherSni[h.InboundId] = true
			}
			pins, ok := replacePastPins(files, h.PinnedPeerCertSha256)
			if !ok {
				continue
			}
			if err := tx.Model(h).Select("PinnedPeerCertSha256").Updates(&model.Host{PinnedPeerCertSha256: pins}).Error; err != nil {
				return err
			}
			changed = append(changed, "host "+h.Remark)
		}
		for i := range inbounds {
			ib := &inbounds[i]
			stream, ok := refreshStreamPins(files, ib, otherSni[ib.Id])
			if !ok {
				continue
			}
			// Only over the text this read: an operator saving the inbound
			// meanwhile wins, and the next run looks again.
			res := tx.Model(&model.Inbound{}).Where("id = ? AND stream_settings = ?", ib.Id, ib.StreamSettings).
				Update("stream_settings", stream)
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected > 0 {
				changed = append(changed, "inbound "+ib.Tag)
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	if len(changed) > 0 {
		logger.Infof("certificate pins: brought the share links in line with the current certificate for %s; "+
			"customers get it when their app refreshes the subscription", strings.Join(changed, ", "))
	}
	next, err := json.Marshal(files)
	if err != nil || string(next) == stored {
		return err
	}
	// Last, so a run that failed above still knows the certificate it has to replace.
	return s.settingService.saveSetting(certPinsKey, string(next))
}

// localServerCerts lists the certificate files an inbound on this machine serves.
// A node's inbound names files on the node, whose own panel looks after them.
func localServerCerts(ib *model.Inbound) []string {
	if ib.NodeID != nil || !strings.Contains(ib.StreamSettings, "certificateFile") {
		return nil
	}
	var stream struct {
		Security    string `json:"security"`
		TLSSettings struct {
			Certificates []struct {
				File  string `json:"certificateFile"`
				Usage string `json:"usage"`
			} `json:"certificates"`
		} `json:"tlsSettings"`
	}
	if json.Unmarshal([]byte(ib.StreamSettings), &stream) != nil || stream.Security != "tls" {
		return nil
	}
	var paths []string
	for _, c := range stream.TLSSettings.Certificates {
		path := strings.TrimSpace(c.File)
		if path != "" && (c.Usage == "" || c.Usage == "encipherment") && !slices.Contains(paths, path) {
			paths = append(paths, path)
		}
	}
	return paths
}

// now is the record once the file holds chain; what it held before moves to the past.
func (c *certPins) now(chain []*x509.Certificate) *certPins {
	next := &certPins{Leaf: certHash(chain[0])}
	for _, ca := range chain[1:] {
		if ca.IsCA {
			next.CAs = append(next.CAs, certHash(ca))
		}
	}
	if c == nil {
		return next
	}
	if c.Leaf == next.Leaf {
		next.Past, next.PastCAs = c.Past, c.PastCAs
		return next
	}
	next.Past = pastPins(append([]string{c.Leaf}, c.Past...), next.Leaf)
	next.PastCAs = pastPins(append(slices.Clone(c.CAs), c.PastCAs...), "")
	return next
}

// pastPins drops repeats and current, keeping the newest.
func pastPins(pins []string, current string) []string {
	var out []string
	for _, p := range pins {
		if p != current && !slices.Contains(out, p) && len(out) < maxPastPins {
			out = append(out, p)
		}
	}
	return out
}

// refresh puts the current certificate into a list that pins an earlier one. The one
// just replaced stays beside it, since xray serves it until it rereads the file.
//
// With own set the list belongs to an inbound serving this file, so a list naming
// the file's issuer and an unknown certificate, but not the current one, was made
// from a certificate that was renewed before the panel kept a record.
func (c *certPins) refresh(pins []string, own bool) ([]string, bool) {
	at, unknown, issuer := -1, -1, false
	for i, pin := range pins {
		h := pinHex(pin)
		switch {
		case h == c.Leaf:
			return pins, false
		case slices.Contains(c.Past, h):
			if at < 0 {
				at = i
			}
		case slices.Contains(c.CAs, h) || slices.Contains(c.PastCAs, h):
			issuer = true
		case h != "" && unknown < 0:
			unknown = i
		}
	}
	if at < 0 && own && issuer {
		at = unknown
	}
	if at < 0 {
		return pins, false
	}
	out := make([]string, 0, len(pins)+1)
	for i, pin := range pins {
		if i == at {
			out = append(out, c.Leaf)
		}
		if past := slices.Index(c.Past, pinHex(pin)); past <= 0 {
			out = append(out, pin)
		}
	}
	// The issuers are what let a client accept the next renewal by name; a list
	// that never had them pins the certificate alone on purpose.
	if issuer {
		for _, ca := range c.CAs {
			if !slices.ContainsFunc(out, func(p string) bool { return pinHex(p) == ca }) {
				out = append(out, ca)
			}
		}
	}
	return out, true
}

// replacePastPins refreshes a list that may pin any of the files, by exact hash only.
func replacePastPins(files map[string]*certPins, pins []string) ([]string, bool) {
	if len(pins) == 0 {
		return pins, false
	}
	changed := false
	for _, c := range files {
		if next, ok := c.refresh(pins, false); ok {
			pins, changed = next, true
		}
	}
	return pins, changed
}

// refreshStreamPins returns an inbound's stream settings with its pins, and its
// external proxies' pins, brought up to date, and whether anything changed.
func refreshStreamPins(files map[string]*certPins, ib *model.Inbound, otherSni bool) (string, bool) {
	if !strings.Contains(ib.StreamSettings, "pinnedPeerCertSha256") {
		return "", false
	}
	stream := map[string]any{}
	dec := json.NewDecoder(strings.NewReader(ib.StreamSettings))
	dec.UseNumber()
	if dec.Decode(&stream) != nil {
		return "", false
	}
	changed := false
	proxies, _ := stream["externalProxy"].([]any)
	for _, p := range proxies {
		ep, _ := p.(map[string]any)
		if sni, _ := ep["sni"].(string); sni != "" {
			otherSni = true
		}
		if pins, ok := replacePastPins(files, pinList(ep)); ok {
			ep["pinnedPeerCertSha256"] = pins
			changed = true
		}
	}
	tlsSettings, _ := stream["tlsSettings"].(map[string]any)
	client, _ := tlsSettings["settings"].(map[string]any)
	if pins, ok := replacePastPins(files, pinList(client)); ok {
		client["pinnedPeerCertSha256"] = pins
		changed = true
	}
	for _, path := range localServerCerts(ib) {
		c := files[path]
		if c == nil {
			continue
		}
		if pins, ok := c.refresh(pinList(client), true); ok {
			client["pinnedPeerCertSha256"] = pins
			changed = true
		}
		if c.nameForRenewal(path, tlsSettings, client, otherSni) {
			changed = true
		}
	}
	if !changed {
		return "", false
	}
	out, err := json.MarshalIndent(stream, "", "  ")
	if err != nil {
		return "", false
	}
	return string(out), true
}

// nameForRenewal makes the links survive the next renewal. A client whose pins miss
// the new certificate still accepts it when a pinned issuer signed it for a name the
// client checks. Behind a borrowed SNI no name it checks is the certificate's own,
// so the certificate's own name is added to the check. It never leaves the client.
func (c *certPins) nameForRenewal(path string, tlsSettings, client map[string]any, otherSni bool) bool {
	leaf, issuer := false, false
	for _, pin := range pinList(client) {
		h := pinHex(pin)
		leaf = leaf || h == c.Leaf
		issuer = issuer || slices.Contains(c.CAs, h)
	}
	host := certreload.Host(path)
	if !leaf || !issuer || host == "" {
		return false
	}
	names, _ := client["verifyPeerCertByName"].(string)
	if strings.TrimSpace(names) != "" {
		for name := range strings.SplitSeq(names, ",") {
			if certreload.Covers(path, strings.TrimSpace(name)) {
				return false
			}
		}
		client["verifyPeerCertByName"] = strings.TrimSpace(names) + "," + host
		return true
	}
	// With no names set the client checks the SNI. Naming the certificate replaces
	// that check, so it is left alone where a host or proxy brings an SNI of its own.
	sni, _ := tlsSettings["serverName"].(string)
	if sni == "" || otherSni || certreload.Covers(path, sni) {
		return false
	}
	client["verifyPeerCertByName"] = host
	return true
}

func pinList(settings map[string]any) []string {
	raw, _ := settings["pinnedPeerCertSha256"].([]any)
	if raw == nil {
		pins, _ := settings["pinnedPeerCertSha256"].([]string)
		return pins
	}
	out := make([]string, 0, len(raw))
	for _, v := range raw {
		if s, ok := v.(string); ok && s != "" {
			out = append(out, s)
		}
	}
	return out
}

// pinHex is a pin in bare lowercase hex whichever way it was typed, or "" for none.
func pinHex(pin string) string {
	raw, err := runtime.DecodeCertPin(strings.TrimSpace(pin))
	if err != nil {
		return ""
	}
	return hex.EncodeToString(raw)
}

func certHash(cert *x509.Certificate) string {
	sum := sha256.Sum256(cert.Raw)
	return hex.EncodeToString(sum[:])
}
