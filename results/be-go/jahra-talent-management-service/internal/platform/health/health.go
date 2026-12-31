// Package health serves the probes: /health (compatible with the NestJS output),
// /live (process is up) and /ready (database reachable, and not about to stop).
package health

import (
	"context"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"example.com/tmf/jahra-talent-management-service/internal/platform/database"
)

// How long a ping may take; how long a probe waits for one when the database has answered another within trust.
const (
	limit    = 2 * time.Second
	patience = 250 * time.Millisecond
	trust    = 3 * time.Second
)

// pulse asks whether the database is there. Under load a ping may have to wait for a new connection, a second or more
// while the others are at work: that is slow, not gone, and a busy copy that says no sends its load to the others,
// until none is left. An error counts at once, and so does a database that has fallen silent: asked every two seconds,
// as in deploy/, the copy is out within five.
type pulse struct {
	ping           func(context.Context) error
	answered, mute atomic.Int64 // when it answered last, and when a ping last came to nothing, in ns
}

func (p *pulse) beats() bool {
	done := make(chan error, 1)
	go func() { // it goes on when nobody waits for it any more: the next probe wants to know
		ctx, cancel := context.WithTimeout(context.Background(), limit)
		defer cancel()
		err := p.ping(ctx)
		if err == nil {
			p.answered.Store(time.Now().UnixNano())
		} else {
			p.mute.Store(time.Now().UnixNano())
		}
		done <- err
	}()
	select {
	case err := <-done:
		return err == nil
	case <-time.After(patience):
	}
	last := p.answered.Load()
	if time.Since(time.Unix(0, last)) < trust {
		return true
	}
	if p.mute.Load() > last {
		return false
	}
	return <-done == nil
}

// Register adds the probe routes. They are outside the API base path and never
// require authentication.
func Register(r gin.IRoutes, db *gorm.DB, service string, stopping func() bool) {
	register(r, &pulse{ping: func(ctx context.Context) error { return database.Ping(ctx, db) }}, service, stopping)
}

func register(r gin.IRoutes, db *pulse, service string, stopping func() bool) {
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "timestamp": time.Now().UTC().Format(time.RFC3339Nano), "service": service})
	})
	r.GET("/live", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })
	r.GET("/ready", func(c *gin.Context) {
		up := !stopping() && db.beats()
		if stopping() { // also when it was asked to while the database was
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "stopping"})
			return
		}
		if !up {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "unavailable", "checks": gin.H{"database": "down"}})
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "ok", "checks": gin.H{"database": "up"}})
	})
}
