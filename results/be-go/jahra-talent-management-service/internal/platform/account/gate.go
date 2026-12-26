package account

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
)

// Trust lets the pages of other origins change something here: those that may read the
// answers too (CORS_ORIGINS). "*" is none of them.
func (s *Service) Trust(origins []string) {
	for _, o := range origins {
		_ = s.sites.AddTrustedOrigin(strings.TrimSuffix(strings.ToLower(o), "/"))
	}
}

// SameSite refuses (cross-site) what a page of another site makes a browser change here.
// The cookie does not come along from there (SameSite=Strict); this is for browsers that
// do not know that rule, and for signing in, which needs no cookie. Programs send
// neither of the headers that tell.
func (s *Service) SameSite() gin.HandlerFunc {
	return func(c *gin.Context) {
		if s.sites.Check(c.Request) != nil {
			apperr.Write(c, apperr.Refuse(http.StatusForbidden, "cross-site", "This request comes from another site"))
			return
		}
		c.Next()
	}
}

// Gate runs after auth.Middleware, before every route. It refuses what SameSite does,
// and lets somebody who still has a temporary password do nothing but change it
// (password-change).
func (s *Service) Gate() gin.HandlerFunc {
	sameSite := s.SameSite()
	return func(c *gin.Context) {
		if me := SessionOf(c); me != nil && me.MustChange && !whileTemporary(c.FullPath()) {
			apperr.Write(c, apperr.Refuse(http.StatusForbidden, "password-change", "The temporary password has to be changed first"))
			return
		}
		sameSite(c)
	}
}

// whileTemporary are the addresses that are answered before the password is changed:
// /access, /session and /session/password.
func whileTemporary(route string) bool {
	return !strings.Contains(route, ":") &&
		(strings.HasSuffix(route, "/access") || strings.HasSuffix(route, "/session") || strings.HasSuffix(route, "/session/password"))
}
