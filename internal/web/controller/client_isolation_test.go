package controller

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
)

const bossSubId = "boss-sub-id"

func seedIsolation(t *testing.T) (f sharedFixture, bossId, ownId int) {
	t.Helper()
	f = seedSharedInbound(t)
	db := database.GetDB()
	for email, sub := range map[string]string{bossCustomer: bossSubId, ownedCustomer: "own-sub-id"} {
		if err := db.Model(&model.ClientRecord{}).Where("email = ?", email).Updates(map[string]any{"sub_id": sub, "group_name": "vip"}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&model.ClientGroup{Name: "vip"}).Error; err != nil && email == bossCustomer {
			t.Logf("group row: %v", err)
		}
	}
	if err := db.Model(&model.Inbound{}).Where("id = ?", f.inbound).Update("enable", true).Error; err != nil {
		t.Fatal(err)
	}
	return f, clientIdOf(t, bossCustomer), clientIdOf(t, ownedCustomer)
}

func clientIdOf(t *testing.T, email string) int {
	t.Helper()
	var rec model.ClientRecord
	if err := database.GetDB().Where("email = ?", email).First(&rec).Error; err != nil {
		t.Fatalf("client %s: %v", email, err)
	}
	return rec.Id
}

func jsonRequest(method, path, body string) *http.Request {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	return req
}

// Each page the panel builds from a shared inbound or group lists clients of several
// admins; a reseller's copy of it names only their own.
func TestAResellerReadsNoOtherAdminsClient(t *testing.T) {
	f, bossId, _ := seedIsolation(t)
	reseller, boss := newOwnerEngine(f.reseller), newOwnerEngine(f.boss)
	in := strconv.Itoa(f.inbound)
	for _, tc := range []struct {
		method, path, body string
		lists              bool // the reseller's own client must be in it
	}{
		{"GET", "/inbounds/" + in + "/info", "", true},
		{"GET", "/inbounds/" + in + "/clients", "", true},
		{"GET", "/inbounds/summary", "", false},
		{"GET", "/clients/list", "", true},
		{"GET", "/clients/list/paged?page=1&pageSize=50", "", true},
		{"GET", "/clients/userSuggestions?search=example", "", true},
		{"GET", "/clients/detachCandidates?inboundId=" + in, "", true},
		{"GET", "/clients/attachCandidates?sourceId=" + in, "", false},
		{"GET", "/clients/groups/clientPage?group=vip&mode=links&page=1", "", true},
		{"GET", "/clients/groups/subLinks/export?group=vip", "", false},
		{"GET", "/clients/get?email=" + url.QueryEscape(bossCustomer), "", false},
		{"GET", "/clients/usageHistory/" + url.PathEscape(bossCustomer), "", false},
		{"GET", "/clients/wireguardDevices?email=" + url.QueryEscape(bossCustomer), "", false},
		{"GET", "/clients/get/subId/" + bossSubId, "", false},
		{"GET", "/clients/subLinks/" + bossSubId, "", false},
		{"GET", "/clients/tunnelConfigs/" + strconv.Itoa(bossId), "", false},
		{"POST", "/clients/subLinks/lookup", `{"emails":["` + bossCustomer + `"]}`, false},
		{"POST", "/clients/lastOnline", "", false},
		{"POST", "/clients/onlines", "", false},
	} {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			rec := serve(reseller, jsonRequest(tc.method, "/panel/api"+tc.path, tc.body))
			body := rec.Body.String()
			for _, secret := range []string{bossSecret, bossCustomer, bossSubId} {
				if strings.Contains(body, secret) {
					t.Errorf("the reseller was handed %q: %d %s", secret, rec.Code, body)
				}
			}
			if !tc.lists {
				return
			}
			if rec.Code != http.StatusOK || !strings.Contains(body, ownedCustomer) && !strings.Contains(body, "mine-uuid") {
				t.Errorf("the reseller's own client is missing: %d %s", rec.Code, body)
			}
			full := serve(boss, jsonRequest(tc.method, "/panel/api"+tc.path, tc.body)).Body.String()
			if !strings.Contains(full, bossCustomer) && !strings.Contains(full, bossSecret) {
				t.Errorf("the super admin's copy lost a client: %s", full)
			}
		})
	}
}

// A write names its clients by email, id, group or a saved selection; none of the
// four reaches a client of another admin.
func TestAResellerChangesNoOtherAdminsClient(t *testing.T) {
	f, bossId, _ := seedIsolation(t)
	db := database.GetDB()
	other := model.Inbound{
		UserId: f.reseller.Id, Tag: "reseller-own", Protocol: model.VLESS, Port: 40202,
		Settings: `{"clients":[],"decryption":"none"}`, StreamSettings: `{"network":"tcp","security":"none"}`, Sniffing: "{}",
	}
	if err := db.Create(&other).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.Inbound{}).Where("id IN ?", []int{f.inbound, other.Id}).Update("enable", false).Error; err != nil {
		t.Fatal(err)
	}
	engine := newOwnerEngine(f.reseller)
	in, email, id := strconv.Itoa(f.inbound), url.QueryEscape(bossCustomer), strconv.Itoa(bossId)
	named := `{"emails":["` + bossCustomer + `"]`
	state := func() string {
		var rec model.ClientRecord
		if err := db.First(&rec, bossId).Error; err != nil {
			t.Fatalf("the other admin's client is gone: %v", err)
		}
		var on []int
		if err := db.Model(&model.ClientInbound{}).Where("client_id = ?", bossId).Order("inbound_id").Pluck("inbound_id", &on).Error; err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal([]any{rec, on, strings.Contains(storedSettings(t, f.inbound), bossSecret)})
		return string(raw)
	}
	before := state()
	for _, tc := range []struct{ method, path, body string }{
		{"POST", "/clients/update?email=" + email, `{"email":"` + bossCustomer + `","enable":false}`},
		{"POST", "/clients/del?email=" + email, ""},
		{"DELETE", "/clients/del?email=" + email, ""},
		{"POST", "/clients/wireguardDevices?email=" + email, `{"name":"x"}`},
		{"PUT", "/clients/wireguardDevices/limit?email=" + email, `{"limit":9}`},
		{"POST", "/clients/bulkAdjust", named + `,"addDays":5}`},
		{"POST", "/clients/bulkDisable", named + `}`},
		{"POST", "/clients/bulkDel", named + `}`},
		{"POST", "/clients/bulkDetach", named + `,"inboundIds":[` + in + `]}`},
		{"POST", "/clients/bulkAttach", named + `,"inboundIds":[` + strconv.Itoa(other.Id) + `]}`},
		{"POST", "/clients/bulkResetTraffic", named + `}`},
		{"POST", "/clients/groups/bulkRemove", named + `}`},
		{"POST", "/clients/bulkAttach", `{"inboundIds":[` + strconv.Itoa(other.Id) + `],"selection":{"mode":"explicit","sourceId":` + in + `,"clientIds":[` + id + `]}}`},
		{"POST", "/clients/bulkAttach", `{"inboundIds":[` + strconv.Itoa(other.Id) + `],"selection":{"mode":"allMatching","sourceId":` + in + `}}`},
		{"POST", "/clients/bulkDetach", `{"requestId":"5b0f8c1e-6d0a-4c39-9b61-3f0f2f7f2a10","inboundIds":[` + in + `],"selection":{"mode":"explicit","clientIds":[` + id + `]}}`},
	} {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			rec := serve(engine, jsonRequest(tc.method, "/panel/api"+tc.path, tc.body))
			// A scoped detachment runs behind its reply.
			for strings.Contains(tc.body, "requestId") {
				job := serve(engine, httptest.NewRequest(http.MethodGet, "/panel/api/clients/bulkDetach/5b0f8c1e-6d0a-4c39-9b61-3f0f2f7f2a10", nil))
				if !strings.Contains(job.Body.String(), `"running":true`) {
					break
				}
				time.Sleep(10 * time.Millisecond)
			}
			if after := state(); after != before {
				t.Fatalf("%d %s\nchanged the other admin's client\nfrom %s\nto   %s", rec.Code, rec.Body.String(), before, after)
			}
		})
	}
}
