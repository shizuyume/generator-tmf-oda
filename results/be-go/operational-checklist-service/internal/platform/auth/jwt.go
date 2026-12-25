package auth

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"
)

// JWTConfig configures NewJWT.
type JWTConfig struct {
	JWKSURL  string   // required; https (http only for loopback hosts)
	Issuer   string   // required; exact match of "iss"
	Audience []string // required; token "aud" must contain any of these
	// Algorithms is the signing-algorithm allowlist (default RS256, ES256).
	// "none" is always rejected; HS* only work when listed explicitly.
	Algorithms []string
	Leeway     time.Duration // clock skew tolerance for exp/nbf
	// RolesClaim / PermissionsClaim name the claims holding roles and
	// permissions (defaults "roles", "permissions"). Dotted paths such as
	// "realm_access.roles" walk nested objects.
	RolesClaim, PermissionsClaim string
}

type jwtVerifier struct {
	kf           keyfunc.Keyfunc
	parser       *jwt.Parser
	roles, perms string
}

// NewJWT returns a Bearer-token Verifier backed by a remote JWKS. The JWKS is
// refreshed in the background until ctx is cancelled.
func NewJWT(ctx context.Context, cfg JWTConfig) (Verifier, error) {
	if cfg.Issuer == "" || len(cfg.Audience) == 0 {
		return nil, errors.New("auth: JWT issuer and audience are required")
	}
	if err := checkJWKSURL(cfg.JWKSURL); err != nil {
		return nil, err
	}
	algs := cfg.Algorithms
	if len(algs) == 0 {
		algs = []string{"RS256", "ES256"}
	}
	for _, a := range algs {
		if strings.EqualFold(a, "none") || jwt.GetSigningMethod(a) == nil {
			return nil, fmt.Errorf("auth: unsupported JWT algorithm %q", a)
		}
	}
	kf, err := keyfunc.NewDefaultCtx(ctx, []string{cfg.JWKSURL})
	if err != nil {
		return nil, fmt.Errorf("auth: JWKS: %w", err)
	}
	v := &jwtVerifier{
		kf: kf,
		parser: jwt.NewParser(
			jwt.WithValidMethods(algs),
			jwt.WithIssuer(cfg.Issuer),
			jwt.WithAudience(cfg.Audience...),
			jwt.WithLeeway(cfg.Leeway),
			jwt.WithExpirationRequired(),
		),
		roles: orDefault(cfg.RolesClaim, "roles"),
		perms: orDefault(cfg.PermissionsClaim, "permissions"),
	}
	return v, nil
}

func checkJWKSURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return errors.New("auth: JWKS URL must be an absolute URL")
	}
	switch u.Scheme {
	case "https":
		return nil
	case "http":
		h := u.Hostname()
		if ip := net.ParseIP(h); h == "localhost" || (ip != nil && ip.IsLoopback()) {
			return nil
		}
	}
	return errors.New("auth: JWKS URL must use https")
}

func orDefault(s, def string) string {
	if s == "" {
		return def
	}
	return s
}

func (v *jwtVerifier) Verify(r *http.Request) (*Principal, error) {
	scheme, raw, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	raw = strings.TrimSpace(raw)
	if !ok || !strings.EqualFold(scheme, "Bearer") || raw == "" {
		return nil, ErrUnauthenticated
	}
	claims := jwt.MapClaims{}
	if _, err := v.parser.ParseWithClaims(raw, claims, v.kf.KeyfuncCtx(r.Context())); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrUnauthenticated, err)
	}
	sub, _ := claims.GetSubject()
	scopes := stringList(claims["scope"])
	if len(scopes) == 0 {
		scopes = stringList(claims["scp"])
	}
	return &Principal{
		Subject:     sub,
		Scopes:      scopes,
		Roles:       stringList(lookup(claims, v.roles)),
		Permissions: stringList(lookup(claims, v.perms)),
		Claims:      claims,
	}, nil
}

// lookup resolves a claim name; an exact top-level key wins over a dotted path
// (claim names such as "https://example.com/roles" contain dots).
func lookup(m map[string]any, path string) any {
	if v, ok := m[path]; ok {
		return v
	}
	var cur any = m
	for _, seg := range strings.Split(path, ".") {
		obj, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = obj[seg]
	}
	return cur
}

// stringList accepts a space-separated string or a JSON array of strings.
func stringList(v any) []string {
	switch t := v.(type) {
	case string:
		return strings.Fields(t)
	case []any:
		out := make([]string, 0, len(t))
		for _, e := range t {
			if s, ok := e.(string); ok && s != "" {
				out = append(out, s)
			}
		}
		return out
	case []string:
		return t
	}
	return nil
}
