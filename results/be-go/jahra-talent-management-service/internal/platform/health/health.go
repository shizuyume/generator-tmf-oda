// Package health serves the probes: /health (compatible with the NestJS output),
// /live (process is up) and /ready (database reachable, and not about to stop).
package health

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"example.com/tmf/jahra-talent-management-service/internal/platform/database"
)

// Register adds the probe routes. They are outside the API base path and never
// require authentication.
func Register(r gin.IRoutes, db *gorm.DB, service string, stopping func() bool) {
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "timestamp": time.Now().UTC().Format(time.RFC3339Nano), "service": service})
	})
	r.GET("/live", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })
	r.GET("/ready", func(c *gin.Context) {
		if stopping() {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "stopping"})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()
		if err := database.Ping(ctx, db); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "unavailable", "checks": gin.H{"database": "down"}})
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "ok", "checks": gin.H{"database": "up"}})
	})
}
