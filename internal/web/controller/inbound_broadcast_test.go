package controller

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/robfig/cron/v3"

	"github.com/mhsanaei/3x-ui/v3/internal/database/dbtest"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/web/entity"
	"github.com/mhsanaei/3x-ui/v3/internal/web/global"
	"github.com/mhsanaei/3x-ui/v3/internal/web/session"
	"github.com/mhsanaei/3x-ui/v3/internal/web/websocket"
)

type inboundBroadcastServer struct{ hub *websocket.Hub }

func (s inboundBroadcastServer) GetWSHub() any         { return s.hub }
func (inboundBroadcastServer) GetCtx() context.Context { return context.Background() }
func (inboundBroadcastServer) GetCron() *cron.Cron     { return nil }

// The socket is shared by admins who may not see each other's inbounds, so a
// mutation tells them to refetch and never carries the rows themselves.
func TestInboundMutationBroadcastsOnlyAnInvalidate(t *testing.T) {
	dbtest.InitDB(t, filepath.Join(t.TempDir(), "panel.db"))
	router := gin.New()
	group := router.Group("/panel/api/inbounds", func(c *gin.Context) {
		session.SetAPIAuthUser(c, &model.User{Id: 1, Role: model.RoleSuperAdmin})
	})
	NewInboundController(group)
	previous := global.GetWebServer()
	t.Cleanup(func() { global.SetWebServer(previous) })

	hub := websocket.NewHub()
	done := make(chan struct{})
	go func() {
		defer close(done)
		hub.Run()
	}()
	t.Cleanup(func() { hub.Stop(); <-done })
	global.SetWebServer(inboundBroadcastServer{hub})
	subscriber := websocket.NewClient("test")
	hub.Register(subscriber)
	for deadline := time.Now().Add(2 * time.Second); hub.GetClientCount() == 0; {
		if time.Now().After(deadline) {
			t.Fatal("subscriber did not register")
		}
		time.Sleep(time.Millisecond)
	}

	body := `{"protocol":"vless","enable":false,"remark":"created","port":29103,"settings":"{\"clients\":[],\"decryption\":\"none\"}","streamSettings":"{\"network\":\"tcp\",\"security\":\"none\"}"}`
	req := httptest.NewRequest(http.MethodPost, "/panel/api/inbounds/add", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	var response entity.Msg
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil || !response.Success {
		t.Fatalf("add failed: %s (%v)", rec.Body, err)
	}
	select {
	case data := <-subscriber.Send:
		var event struct {
			Type    websocket.MessageType
			Payload json.RawMessage
		}
		if err := json.Unmarshal(data, &event); err != nil || event.Type != websocket.MessageTypeInvalidate {
			t.Fatalf("unexpected WebSocket type %q: %v", event.Type, err)
		}
		if string(event.Payload) != `{"type":"inbounds"}` {
			t.Fatalf("unexpected invalidation payload %s", event.Payload)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("mutation did not publish an inbound event")
	}
}
