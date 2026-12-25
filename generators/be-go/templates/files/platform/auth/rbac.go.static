package auth

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"go.yaml.in/yaml/v3"
)

// NoPolicy as the policy path says that no policy is wanted.
const NoPolicy = "none"

// RBAC maps roles to permission patterns of the form
// "component:resource:action", where any segment may be "*" and a lone "*"
// grants everything.
type RBAC struct {
	roles map[string][]string
	open  bool // no policy file: any authenticated principal is allowed
}

// LoadRBAC reads a YAML policy:
//
//	roles:
//	  admin: ["*"]
//	  reader: ["tmf736:*:read", "tmf736:*:list"]
//
// An empty path, or NoPolicy, returns an RBAC that allows every authenticated
// principal. With JWT the configuration asks for one of the two explicitly.
func LoadRBAC(path string) (*RBAC, error) {
	if path == "" || path == NoPolicy {
		return &RBAC{open: true}, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("auth: read RBAC policy: %w", err)
	}
	var doc struct {
		Roles map[string][]string `yaml:"roles"`
	}
	dec := yaml.NewDecoder(bytes.NewReader(data))
	dec.KnownFields(true)
	if err := dec.Decode(&doc); err != nil && !errors.Is(err, io.EOF) {
		return nil, fmt.Errorf("auth: parse RBAC policy: %w", err)
	}
	for role, pats := range doc.Roles {
		for _, p := range pats {
			if !validPattern(p) {
				return nil, fmt.Errorf("auth: role %q: invalid permission pattern %q", role, p)
			}
		}
	}
	return &RBAC{roles: doc.Roles}, nil
}

// OwnPermissions is the policy of a service whose callers bring their rights with
// them (Principal.Permissions): there are no roles here, and nothing is open.
func OwnPermissions() *RBAC { return &RBAC{} }

func validPattern(p string) bool {
	if p == "*" {
		return true
	}
	segs := strings.Split(p, ":")
	if len(segs) != 3 {
		return false
	}
	for _, s := range segs {
		if s == "" {
			return false
		}
	}
	return true
}

// Allowed reports whether p holds perm. Grants are the principal's
// Permissions, its Scopes and the patterns of its Roles.
func (r *RBAC) Allowed(p *Principal, perm string) bool {
	if p == nil {
		return false
	}
	if r == nil || r.open {
		return true
	}
	grants := [][]string{p.Permissions, p.Scopes}
	for _, role := range p.Roles {
		grants = append(grants, r.roles[role])
	}
	for _, g := range grants {
		for _, pat := range g {
			if match(pat, perm) {
				return true
			}
		}
	}
	return false
}

func match(pattern, perm string) bool {
	if pattern == "*" {
		return true
	}
	ps, qs := strings.Split(pattern, ":"), strings.Split(perm, ":")
	if len(ps) != 3 || len(qs) != 3 {
		return false
	}
	for i := range ps {
		if ps[i] != "*" && ps[i] != qs[i] {
			return false
		}
	}
	return true
}

// Require aborts with 403 unless the authenticated principal holds perm, and
// with 401 when Middleware did not run or produced no principal.
func Require(r *RBAC, perm string, onErr OnError) gin.HandlerFunc {
	return func(c *gin.Context) {
		p, ok := FromContext(c)
		if !ok {
			fail(c, onErr, http.StatusUnauthorized, "Invalid or missing credentials")
			return
		}
		if !r.Allowed(p, perm) {
			fail(c, onErr, http.StatusForbidden, "Forbidden")
			return
		}
		c.Next()
	}
}
