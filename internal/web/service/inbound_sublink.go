package service

import (
	"sync"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/util/common"
)

// TunnelConfig is one WireGuard .conf, AmneziaWG .conf or TUIC Clash YAML of a
// client, for one address it dials; Family is "v6"/"v4" behind an IPv6 entry server.
type TunnelConfig struct {
	InboundId int    `json:"inboundId" example:"3"`
	Protocol  string `json:"protocol" example:"wireguard"`
	Email     string `json:"email" example:"alice"`
	// DeviceId names an extra WireGuard device of the client; empty is its primary one.
	DeviceId   string `json:"deviceId,omitempty" example:""`
	DeviceName string `json:"deviceName,omitempty" example:""`
	Disabled   bool   `json:"disabled,omitempty" example:"false"`
	Address    string `json:"address" example:"[2001:db8::1]"`
	Port       int    `json:"port" example:"51820"`
	Family     string `json:"family" example:"v6"`
	Endpoint   string `json:"endpoint" example:"[2001:db8::1]:51820"`
	Remark     string `json:"remark" example:"WG - alice · IPv6"`
	Text       string `json:"text" example:"[Interface]\nPrivateKey = ...\n[Peer]\nEndpoint = [2001:db8::1]:51820"`
}

// InboundClientLinks is one client's share links and tunnel configs on one inbound.
type InboundClientLinks struct {
	Email   string         `json:"email" example:"alice"`
	Links   []string       `json:"links" example:"[\"vless://uuid@host:443?security=reality#alice\"]"`
	Configs []TunnelConfig `json:"configs"`
}

type SubLinkProvider interface {
	SubLinksForSubId(host, subId string) ([]string, error)
	HandImportSubLinksForSubId(host, subId string) ([]string, error)
	LinksForClient(host string, inbound *model.Inbound, email string) []string
	LinksForInbounds(host string, inbounds []*model.Inbound) []string
	TunnelConfigsForClient(host string, inbounds []*model.Inbound, email string) []TunnelConfig
	// InboundClientLinks lists the inbound's clients in settings order; nil emails means all of them.
	InboundClientLinks(host string, inbound *model.Inbound, emails []string) []InboundClientLinks
}

// ClientBatchLinkProvider lets LinkProvider render all links for one client
// across multiple inbounds with one host preload and primed client metadata.
type ClientBatchLinkProvider interface {
	LinksForClientInbounds(host string, inbounds []*model.Inbound, rec *model.ClientRecord, flowByInbound map[int]string) []string
}

var (
	subLinkProviderMu         sync.RWMutex
	registeredSubLinkProvider SubLinkProvider
)

func RegisterSubLinkProvider(p SubLinkProvider) {
	subLinkProviderMu.Lock()
	defer subLinkProviderMu.Unlock()
	registeredSubLinkProvider = p
}

// subLinkProvider guards the registry: startup writes it while link requests read it.
func subLinkProvider() SubLinkProvider {
	subLinkProviderMu.RLock()
	defer subLinkProviderMu.RUnlock()
	return registeredSubLinkProvider
}

func (s *InboundService) GetSubLinks(host, subId string) ([]string, error) {
	provider := subLinkProvider()
	if provider == nil {
		return nil, common.NewError("sub link provider not registered")
	}
	return provider.SubLinksForSubId(host, subId)
}

// GetHandImportSubLinks lists the MTProto, WireGuard and AmneziaWG configs of a subscription.
func (s *InboundService) GetHandImportSubLinks(host, subId string) ([]string, error) {
	provider := subLinkProvider()
	if provider == nil {
		return nil, common.NewError("sub link provider not registered")
	}
	return provider.HandImportSubLinksForSubId(host, subId)
}

func (s *InboundService) GetAllInboundLinks(host string, userId int) ([]string, error) {
	provider := subLinkProvider()
	if provider == nil {
		return nil, common.NewError("sub link provider not registered")
	}
	inbounds, err := s.GetInbounds(userId)
	if err != nil {
		return nil, err
	}
	return provider.LinksForInbounds(host, inbounds), nil
}

// GetInboundLinks renders one of the user's inbounds the way GetAllInboundLinks renders them all.
func (s *InboundService) GetInboundLinks(host string, userId, inboundId int) ([]string, error) {
	provider := subLinkProvider()
	if provider == nil {
		return nil, common.NewError("sub link provider not registered")
	}
	db := database.GetDB()
	inbound := &model.Inbound{}
	if err := db.Scopes(database.OwnedInbounds(userId)).First(inbound, inboundId).Error; err != nil {
		return nil, err
	}
	inbounds := []*model.Inbound{inbound}
	if err := attachClientStats(db, inbounds); err != nil {
		return nil, err
	}
	return provider.LinksForInbounds(host, inbounds), nil
}

func (s *InboundService) GetAllClientLinks(host string, email string) ([]string, error) {
	if email == "" {
		return nil, common.NewError("client email is required")
	}
	provider := subLinkProvider()
	if provider == nil {
		return nil, common.NewError("sub link provider not registered")
	}
	rec, err := s.clientService.GetRecordByEmail(nil, email)
	if err != nil {
		return nil, err
	}
	var linkRows []struct {
		InboundId    int
		FlowOverride string
	}
	if err := database.GetDB().Table("client_inbounds").
		Select("inbound_id, flow_override").
		Where("client_id = ?", rec.Id).
		Order("inbound_id ASC").
		Scan(&linkRows).Error; err != nil {
		return nil, err
	}
	if len(linkRows) == 0 {
		return nil, nil
	}
	inboundIds := make([]int, len(linkRows))
	flowByInbound := make(map[int]string, len(linkRows))
	for i, row := range linkRows {
		inboundIds[i] = row.InboundId
		if row.FlowOverride != "" {
			flowByInbound[row.InboundId] = row.FlowOverride
		}
	}

	batchProvider, canBatch := provider.(ClientBatchLinkProvider)
	if !canBatch {
		fullByID, getErr := s.GetInboundsByIDs(inboundIds)
		if getErr != nil {
			return nil, getErr
		}
		var links []string
		for _, ibId := range inboundIds {
			inbound := fullByID[ibId]
			if inbound == nil {
				return nil, common.NewErrorf("inbound %d not found", ibId)
			}
			links = append(links, provider.LinksForClient(host, inbound, email)...)
		}
		return links, nil
	}

	metas, metaErrs := s.GetInboundMetaBatch(inboundIds)
	for _, ibId := range inboundIds {
		if mErr := metaErrs[ibId]; mErr != nil {
			return nil, mErr
		}
	}

	// WireGuard/AmneziaWG need peer keys and TUIC reads embedded client eligibility/credentials.
	var fullSettingsIDs []int
	for _, ibId := range inboundIds {
		m := metas[ibId]
		if m != nil && (m.Protocol == model.WireGuard || m.Protocol == model.AmneziaWG || m.Protocol == model.TUIC) {
			fullSettingsIDs = append(fullSettingsIDs, ibId)
		}
	}
	var fullInbounds map[int]*model.Inbound
	if len(fullSettingsIDs) > 0 {
		var fErr error
		fullInbounds, fErr = s.GetInboundsByIDs(fullSettingsIDs)
		if fErr != nil {
			return nil, fErr
		}
	}

	inbounds := make([]*model.Inbound, 0, len(inboundIds))
	for _, ibId := range inboundIds {
		if fullIb := fullInbounds[ibId]; fullIb != nil {
			inbounds = append(inbounds, fullIb)
			continue
		}
		inbounds = append(inbounds, metas[ibId].ToInboundShell())
	}

	return batchProvider.LinksForClientInbounds(host, inbounds, rec, flowByInbound), nil
}

// GetTunnelConfigs is every WireGuard, AmneziaWG and TUIC config of one client
// record across the inbounds it is attached to; other protocols give none.
func (s *InboundService) GetTunnelConfigs(host string, clientId int) ([]TunnelConfig, error) {
	provider := subLinkProvider()
	if provider == nil {
		return nil, common.NewError("sub link provider not registered")
	}
	rec, err := s.clientService.GetByID(clientId)
	if err != nil {
		return nil, err
	}
	inboundIds, err := s.clientService.GetInboundIdsForRecord(rec.Id)
	if err != nil {
		return nil, err
	}
	inbounds := make([]*model.Inbound, 0, len(inboundIds))
	for _, ibId := range inboundIds {
		inbound, getErr := s.GetInbound(ibId)
		if getErr != nil {
			return nil, getErr
		}
		inbounds = append(inbounds, inbound)
	}
	configs := []TunnelConfig{}
	return append(configs, provider.TunnelConfigsForClient(host, inbounds, rec.Email)...), nil
}
