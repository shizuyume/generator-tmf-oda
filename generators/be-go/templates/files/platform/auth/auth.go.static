// Package auth authenticates requests (API key, JWT via JWKS, or none) and
// authorizes them with a small role/permission RBAC model.
//
// Errors are rendered by the application through an injected OnError
// callback, so this package never decides the response body shape.
package auth

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
)

// ErrUnauthenticated is returned (possibly wrapped) by every Verifier when a
// request carries no valid credentials.
var ErrUnauthenticated = errors.New("auth: unauthenticated")

// AnonymousSubject is the subject of the principal produced by NewNone.
const AnonymousSubject = "anonymous"

// OnError renders an error response. Implementations write the body; the
// middleware aborts the chain afterwards.
type OnError func(c *gin.Context, status int, message string)

// Principal is the authenticated caller.
type Principal struct {
	Subject     string
	Scopes      []string
	Roles       []string
	Permissions []string
	Claims      map[string]any
}

// Verifier authenticates a request.
type Verifier interface {
	Verify(r *http.Request) (*Principal, error)
}

type ctxKey struct{}

// NewContext returns a copy of ctx carrying p.
func NewContext(ctx context.Context, p *Principal) context.Context {
	return context.WithValue(ctx, ctxKey{}, p)
}

// FromContext returns the principal stored by Middleware. It accepts either
// the request context or a *gin.Context.
func FromContext(ctx context.Context) (*Principal, bool) {
	if gc, ok := ctx.(*gin.Context); ok {
		if gc.Request == nil {
			return nil, false
		}
		ctx = gc.Request.Context()
	}
	p, ok := ctx.Value(ctxKey{}).(*Principal)
	return p, ok && p != nil
}

// Middleware authenticates every request with v. Failures produce a generic
// 401 without detail so verification errors are not leaked to callers.
func Middleware(v Verifier, onErr OnError) gin.HandlerFunc {
	return func(c *gin.Context) {
		p, err := v.Verify(c.Request)
		if err != nil {
			fail(c, onErr, http.StatusUnauthorized, "Invalid or missing credentials")
			return
		}
		c.Request = c.Request.WithContext(NewContext(c.Request.Context(), p))
		c.Next()
	}
}

func fail(c *gin.Context, onErr OnError, status int, msg string) {
	if onErr == nil {
		c.AbortWithStatus(status)
		return
	}
	onErr(c, status, msg)
	c.Abort()
}

// --- API key ---------------------------------------------------------------

type apiKey struct{ sum [32]byte }

// NewAPIKey returns a Verifier that compares the x-api-key header with key in
// constant time. Both sides are hashed first so the key length is not leaked.
func NewAPIKey(key string) (Verifier, error) {
	if key == "" {
		return nil, errors.New("auth: API key must not be empty")
	}
	return apiKey{sum: sha256.Sum256([]byte(key))}, nil
}

func (a apiKey) Verify(r *http.Request) (*Principal, error) {
	got := r.Header.Get("X-API-Key")
	if got == "" {
		return nil, ErrUnauthenticated
	}
	sum := sha256.Sum256([]byte(got))
	if subtle.ConstantTimeCompare(sum[:], a.sum[:]) != 1 {
		return nil, ErrUnauthenticated
	}
	return &Principal{Subject: "api-key"}, nil
}

// --- none ------------------------------------------------------------------

type none struct{}

// NewNone returns a Verifier that accepts every request as an anonymous
// principal. Intended for AUTH_MODE=none (local development only).
func NewNone() Verifier { return none{} }

func (none) Verify(*http.Request) (*Principal, error) {
	return &Principal{Subject: AnonymousSubject}, nil
}
