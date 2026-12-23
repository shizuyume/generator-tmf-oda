// Package runtime carries the dependencies a component needs, built once by the
// app and passed explicitly (no globals, no container).
package runtime

import (
	"log/slog"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"example.com/tmf/product-catalog-service/internal/platform/apperr"
	"example.com/tmf/product-catalog-service/internal/platform/auth"
	"example.com/tmf/product-catalog-service/internal/platform/config"
	"example.com/tmf/product-catalog-service/internal/platform/filter"
	"example.com/tmf/product-catalog-service/internal/platform/httpx"
	"example.com/tmf/product-catalog-service/internal/platform/ssrf"
)

// Deps are shared by every component.
type Deps struct {
	DB     *gorm.DB
	Config *config.Config
	Logger *slog.Logger
	RBAC   *auth.RBAC
	List   httpx.ListConfig
	Filter filter.Limits
	SSRF   ssrf.Config
}

// Guard returns the authorization middleware for a permission
// "<component>:<resource>:<action>".
func (d Deps) Guard(perm string) gin.HandlerFunc { return auth.Require(d.RBAC, perm, apperr.OnError) }
