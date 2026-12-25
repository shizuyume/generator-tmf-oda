package auth

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

func init() { gin.SetMode(gin.TestMode) }

const (
	testIss = "https://idp.example.com"
	testAud = "svc-api"
	testKID = "k1"
)

func jwksServer(t *testing.T, pub *rsa.PublicKey) *httptest.Server {
	t.Helper()
	b64 := base64.RawURLEncoding.EncodeToString
	body, _ := json.Marshal(map[string]any{"keys": []map[string]string{{
		"kty": "RSA", "kid": testKID, "use": "sig", "alg": "RS256",
		"n": b64(pub.N.Bytes()), "e": b64(big.NewInt(int64(pub.E)).Bytes()),
	}}})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestJWT(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	srv := jwksServer(t, &key.PublicKey)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)

	v, err := NewJWT(ctx, JWTConfig{
		JWKSURL: srv.URL, Issuer: testIss, Audience: []string{"other", testAud},
		Leeway: 5 * time.Second, RolesClaim: "realm_access.roles",
	})
	if err != nil {
		t.Fatal(err)
	}

	now := time.Now()
	base := func() jwt.MapClaims {
		return jwt.MapClaims{
			"iss": testIss, "aud": testAud, "sub": "user-1",
			"exp": now.Add(time.Hour).Unix(), "iat": now.Unix(),
			"scope":        "openid tmf736:*:read",
			"realm_access": map[string]any{"roles": []string{"reader"}},
			"permissions":  []string{"tmf736:resource:list"},
		}
	}
	rs := func(c jwt.MapClaims) string {
		tok := jwt.NewWithClaims(jwt.SigningMethodRS256, c)
		tok.Header["kid"] = testKID
		s, err := tok.SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	with := func(k string, val any) string { c := base(); c[k] = val; return rs(c) }
	without := func(k string) string { c := base(); delete(c, k); return rs(c) }
	hs := func() string {
		tok := jwt.NewWithClaims(jwt.SigningMethodHS256, base())
		tok.Header["kid"] = testKID
		s, _ := tok.SignedString([]byte("secret"))
		return s
	}()
	none := func() string {
		s, _ := jwt.NewWithClaims(jwt.SigningMethodNone, base()).SignedString(jwt.UnsafeAllowNoneSignatureType)
		return s
	}()

	tests := []struct {
		name, header string
		ok           bool
	}{
		{"happy path", "Bearer " + rs(base()), true},
		{"lowercase scheme", "bearer " + rs(base()), true},
		{"aud array any-of", "Bearer " + with("aud", []string{"x", "other"}), true},
		{"exp within leeway", "Bearer " + with("exp", now.Add(-2*time.Second).Unix()), true},
		{"wrong issuer", "Bearer " + with("iss", "https://evil.example.com"), false},
		{"wrong audience", "Bearer " + with("aud", "nope"), false},
		{"missing audience", "Bearer " + without("aud"), false},
		{"expired", "Bearer " + with("exp", now.Add(-time.Minute).Unix()), false},
		{"missing exp", "Bearer " + without("exp"), false},
		{"not yet valid", "Bearer " + with("nbf", now.Add(time.Minute).Unix()), false},
		{"alg none", "Bearer " + none, false},
		{"alg HS256", "Bearer " + hs, false},
		{"garbage", "Bearer abc.def.ghi", false},
		{"missing header", "", false},
		{"basic scheme", "Basic dXNlcjpwYXNz", false},
		{"empty bearer", "Bearer ", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/", nil)
			if tt.header != "" {
				r.Header.Set("Authorization", tt.header)
			}
			p, err := v.Verify(r)
			if tt.ok != (err == nil) {
				t.Fatalf("ok=%v err=%v", tt.ok, err)
			}
			if err != nil {
				if !errors.Is(err, ErrUnauthenticated) {
					t.Fatalf("error %v does not wrap ErrUnauthenticated", err)
				}
				return
			}
			if p.Subject != "user-1" || len(p.Roles) != 1 || p.Roles[0] != "reader" ||
				len(p.Scopes) != 2 || len(p.Permissions) != 1 {
				t.Fatalf("unexpected principal %+v", p)
			}
		})
	}
}

func TestJWTScpAndDottedKey(t *testing.T) {
	claims := map[string]any{"scp": []any{"a", "b"}, "https://x.io/roles": "admin ops"}
	if got := stringList(claims["scp"]); len(got) != 2 {
		t.Fatalf("scp: %v", got)
	}
	if got := stringList(lookup(claims, "https://x.io/roles")); len(got) != 2 {
		t.Fatalf("dotted top-level key: %v", got)
	}
	if lookup(claims, "a.b.c") != nil {
		t.Fatal("missing path should be nil")
	}
}

func TestNewJWTConfigErrors(t *testing.T) {
	ok := JWTConfig{JWKSURL: "https://idp.example.com/jwks", Issuer: testIss, Audience: []string{testAud}}
	tests := []struct {
		name string
		mod  func(*JWTConfig)
	}{
		{"no issuer", func(c *JWTConfig) { c.Issuer = "" }},
		{"no audience", func(c *JWTConfig) { c.Audience = nil }},
		{"no url", func(c *JWTConfig) { c.JWKSURL = "" }},
		{"http non-loopback", func(c *JWTConfig) { c.JWKSURL = "http://idp.example.com/jwks" }},
		{"alg none", func(c *JWTConfig) { c.Algorithms = []string{"none"} }},
		{"unknown alg", func(c *JWTConfig) { c.Algorithms = []string{"XX999"} }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := ok
			tt.mod(&cfg)
			if _, err := NewJWT(context.Background(), cfg); err == nil {
				t.Fatal("expected error")
			}
		})
	}
}

func TestAPIKey(t *testing.T) {
	if _, err := NewAPIKey(""); err == nil {
		t.Fatal("empty key must be rejected")
	}
	v, err := NewAPIKey("s3cret", "", "0ld")
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		name, key string
		ok        bool
	}{
		{"match", "s3cret", true},
		{"the previous one", "0ld", true},
		{"mismatch", "s3cret2", false},
		{"missing", "", false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/", nil)
			if tt.key != "" {
				r.Header.Set("x-api-key", tt.key)
			}
			p, err := v.Verify(r)
			if tt.ok != (err == nil) || (tt.ok && (p.Subject != "api-key" || p.Roles[0] != "api-key")) {
				t.Fatalf("p=%v err=%v", p, err)
			}
		})
	}
}

func writePolicy(t *testing.T, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "rbac.yaml")
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestRBAC(t *testing.T) {
	r, err := LoadRBAC(writePolicy(t, `
roles:
  admin: ["*"]
  reader: ["tmf736:*:read", "tmf736:*:list"]
`))
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name string
		p    *Principal
		perm string
		want bool
	}{
		{"admin wildcard", &Principal{Roles: []string{"admin"}}, "tmf999:x:delete", true},
		{"reader read", &Principal{Roles: []string{"reader"}}, "tmf736:resource:read", true},
		{"reader list", &Principal{Roles: []string{"reader"}}, "tmf736:other:list", true},
		{"reader write denied", &Principal{Roles: []string{"reader"}}, "tmf736:resource:create", false},
		{"reader other component", &Principal{Roles: []string{"reader"}}, "tmf620:resource:read", false},
		{"unknown role", &Principal{Roles: []string{"ghost"}}, "tmf736:resource:read", false},
		{"direct permission", &Principal{Permissions: []string{"tmf736:resource:*"}}, "tmf736:resource:delete", true},
		{"scope grant", &Principal{Scopes: []string{"openid", "*:*:read"}}, "tmf1:r:read", true},
		{"malformed perm", &Principal{Permissions: []string{"tmf736:*:read"}}, "tmf736:read", false},
		{"no grants", &Principal{Subject: "x"}, "tmf736:resource:read", false},
		{"nil principal", nil, "tmf736:resource:read", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := r.Allowed(tt.p, tt.perm); got != tt.want {
				t.Fatalf("got %v want %v", got, tt.want)
			}
		})
	}

	if none, err := LoadRBAC(NoPolicy); err != nil || !none.Allowed(&Principal{}, "a:b:c") {
		t.Fatal("no policy wanted")
	}
	open, err := LoadRBAC("")
	if err != nil || !open.Allowed(&Principal{}, "a:b:c") || open.Allowed(nil, "a:b:c") {
		t.Fatal("empty path must allow any authenticated principal")
	}
	for _, bad := range []string{"roles: {x: [\"a:b\"]}", "roles: {x: [\"a::c\"]}", "rolez: {}", "roles: ["} {
		if _, err := LoadRBAC(writePolicy(t, bad)); err == nil {
			t.Fatalf("policy %q should fail", bad)
		}
	}
	if _, err := LoadRBAC(filepath.Join(t.TempDir(), "missing.yaml")); err == nil {
		t.Fatal("missing file should fail")
	}
}

func TestAccess(t *testing.T) {
	v, _ := NewAPIKey("k")
	r, _ := LoadRBAC(writePolicy(t, `roles: {api-key: ["tmf1:*:read", "tmf1:thing:list"]}`))
	eng := gin.New()
	h := AccessHandler(r, "tmf1", []Resource{{Name: "thing", Actions: []string{"list", "read", "delete"}}, {Name: "hub", Actions: []string{"create"}}}, nil)
	eng.GET("/access", Middleware(v, nil), h)
	eng.GET("/nobody", h)
	req := httptest.NewRequest(http.MethodGet, "/access", nil)
	req.Header.Set("X-API-Key", "k")
	w := httptest.NewRecorder()
	eng.ServeHTTP(w, req)
	if want := `{"subject":"api-key","permissions":{"hub":[],"thing":["list","read"]}}`; w.Body.String() != want {
		t.Fatalf("got %s", w.Body)
	}
	w = httptest.NewRecorder()
	eng.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/nobody", nil))
	if w.Code != 401 {
		t.Fatalf("without a caller: %d", w.Code)
	}
	if n := displayName(&Principal{Claims: map[string]any{"preferred_username": "ana"}}); n != "ana" {
		t.Fatalf("name %q", n)
	}
}

type broken struct{}

func (broken) Verify(*http.Request) (*Principal, error) { return nil, errors.New("no database") }

func TestMiddlewareAndRequire(t *testing.T) {
	v, _ := NewAPIKey("k")
	r, _ := LoadRBAC(writePolicy(t, "roles: {}"))
	onErr := func(c *gin.Context, status int, msg string) { c.JSON(status, gin.H{"message": msg}) }

	eng := gin.New()
	eng.GET("/open", Require(r, "x:y:z", onErr), func(c *gin.Context) { c.Status(200) })
	authed := eng.Group("/", Middleware(v, onErr))
	authed.GET("/who", func(c *gin.Context) {
		p, ok := FromContext(c)
		if !ok {
			c.Status(500)
			return
		}
		c.String(200, p.Subject)
	})
	authed.GET("/admin", Require(r, "x:y:z", onErr), func(c *gin.Context) { c.Status(200) })
	eng.GET("/none", Middleware(NewNone(), nil), func(c *gin.Context) {
		p, _ := FromContext(c.Request.Context())
		c.String(200, p.Subject)
	})

	tests := []struct {
		name, path, key string
		status          int
		body            string
	}{
		{"no key", "/who", "", 401, `{"message":"Invalid or missing credentials"}`},
		{"bad key", "/who", "nope", 401, `{"message":"Invalid or missing credentials"}`},
		{"good key", "/who", "k", 200, "api-key"},
		{"forbidden", "/admin", "k", 403, `{"message":"Forbidden"}`},
		{"require without middleware", "/open", "", 401, `{"message":"Invalid or missing credentials"}`},
		{"none mode", "/none", "", 200, AnonymousSubject},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tt.path, nil)
			if tt.key != "" {
				req.Header.Set("X-API-Key", tt.key)
			}
			w := httptest.NewRecorder()
			eng.ServeHTTP(w, req)
			if w.Code != tt.status || w.Body.String() != tt.body {
				t.Fatalf("got %d %q", w.Code, w.Body.String())
			}
		})
	}

	// A verifier that cannot tell at the moment sends nobody away.
	eng1 := gin.New()
	eng1.GET("/", Middleware(broken{}, onErr), func(c *gin.Context) { c.Status(200) })
	w1 := httptest.NewRecorder()
	if eng1.ServeHTTP(w1, httptest.NewRequest(http.MethodGet, "/", nil)); w1.Code != 503 {
		t.Fatalf("broken verifier: %d", w1.Code)
	}

	// Middleware without onErr still aborts with the status.
	eng2 := gin.New()
	eng2.GET("/", Middleware(v, nil), func(c *gin.Context) { c.Status(200) })
	w := httptest.NewRecorder()
	eng2.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))
	if w.Code != 401 {
		t.Fatalf("got %d", w.Code)
	}
}
