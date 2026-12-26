package auth

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// Resource names what an API lets callers do with one of its collections.
type Resource struct {
	Name    string   // path segment, the middle part of a permission
	Actions []string // list, read, create, update, delete, and what else can be done with a record
}

type access struct {
	Subject     string              `json:"subject"`
	Name        string              `json:"name,omitempty"`
	Permissions map[string][]string `json:"permissions"`
}

// AccessHandler tells the caller who the service takes them for and what they
// may do, so a frontend can leave out what would be refused. It decides nothing:
// every route still checks its own permission (Require).
func AccessHandler(r *RBAC, component string, resources []Resource, onErr OnError) gin.HandlerFunc {
	return func(c *gin.Context) {
		p, ok := FromContext(c)
		if !ok {
			fail(c, onErr, http.StatusUnauthorized, "Invalid or missing credentials")
			return
		}
		c.JSON(http.StatusOK, access{Subject: p.Subject, Name: displayName(p), Permissions: Permissions(r, p, component, resources)})
	}
}

// Permissions is what p may do with each collection.
func Permissions(r *RBAC, p *Principal, component string, resources []Resource) map[string][]string {
	out := make(map[string][]string, len(resources))
	for _, res := range resources {
		allowed := []string{}
		for _, a := range res.Actions {
			if r.Allowed(p, component+":"+res.Name+":"+a) {
				allowed = append(allowed, a)
			}
		}
		out[res.Name] = allowed
	}
	return out
}

// displayName is what the identity provider calls the user, if it says.
func displayName(p *Principal) string {
	for _, claim := range []string{"name", "preferred_username", "email"} {
		if s, ok := p.Claims[claim].(string); ok && s != "" {
			return s
		}
	}
	return ""
}
