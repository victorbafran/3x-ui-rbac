package service

import (
	"context"

	"gorm.io/gorm"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
)

type clientOwnerKey struct{}

// WithClientOwner narrows the client selections run under ctx to one admin's clients
// and inbounds; an ownerId of 0, a super_admin's, leaves them panel-wide.
func WithClientOwner(ctx context.Context, ownerId int) context.Context {
	if ownerId <= 0 {
		return ctx
	}
	return context.WithValue(ctx, clientOwnerKey{}, ownerId)
}

func clientOwnerOf(db *gorm.DB) int {
	if db.Statement == nil || db.Statement.Context == nil {
		return 0
	}
	ownerId, _ := db.Statement.Context.Value(clientOwnerKey{}).(int)
	return ownerId
}

// ownedInContext narrows a query over inbounds to the owner db's context carries.
func ownedInContext(db *gorm.DB) func(*gorm.DB) *gorm.DB {
	return database.OwnedInbounds(clientOwnerOf(db))
}

// ownedOnInbound is the owner's own clients on an inbound, or nil for an unscoped context.
func ownedOnInbound(db *gorm.DB, inboundId int) (map[string]bool, error) {
	ownerId := clientOwnerOf(db)
	if ownerId <= 0 {
		return nil, nil
	}
	byInbound, err := ownedEmailsByInbound(ownerId, []int{inboundId})
	if err != nil {
		return nil, err
	}
	owned := make(map[string]bool, len(byInbound[inboundId]))
	for _, email := range byInbound[inboundId] {
		owned[email] = true
	}
	return owned, nil
}
