package httpsec

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"go.uber.org/goleak"

	"example.com/tmf/jahra-talent-management-service/internal/platform/auth"
)

func init() { gin.SetMode(gin.TestMode) }

func onErr(c *gin.Context, status int, msg string) { c.JSON(status, gin.H{"message": msg}) }

func do(h http.Handler, req *http.Request) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

func TestSecureHeaders(t *testing.T) {
	eng := gin.New()
	eng.Use(SecureHeaders())
	eng.GET("/", func(c *gin.Context) { c.Status(200) })
	w := do(eng, httptest.NewRequest(http.MethodGet, "/", nil))
	want := map[string]string{
		"X-Content-Type-Options":  "nosniff",
		"X-Frame-Options":         "DENY",
		"Referrer-Policy":         "no-referrer",
		"Cache-Control":           "no-store",
		"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
		"X-Powered-By":            "",
	}
	for k, v := range want {
		if got := w.Header().Get(k); got != v {
			t.Errorf("%s = %q, want %q", k, got, v)
		}
	}
}

func TestCORSConfigErrors(t *testing.T) {
	for _, cfg := range []CORSConfig{
		{Origins: []string{"*"}, Credentials: true},
		{Origins: []string{"example.com"}},
		{Origins: []string{"https://a.example.com/path"}},
		{Origins: []string{"ftp://a.example.com"}},
	} {
		if _, err := CORS(cfg); err == nil {
			t.Errorf("CORS(%+v) should fail", cfg)
		}
	}
}

func TestCORS(t *testing.T) {
	strict, err := CORS(CORSConfig{
		Origins: []string{"https://app.example.com"}, Credentials: true,
		ExposeHeaders: []string{"X-Total-Count"}, MaxAge: 10 * time.Minute,
	})
	if err != nil {
		t.Fatal(err)
	}
	open, err := CORS(CORSConfig{Origins: []string{"*"}})
	if err != nil {
		t.Fatal(err)
	}
	mk := func(mw gin.HandlerFunc) *gin.Engine {
		eng := gin.New()
		eng.Use(mw)
		eng.Any("/x", func(c *gin.Context) { c.Status(200) })
		return eng
	}
	se, oe := mk(strict), mk(open)

	tests := []struct {
		name, method, origin string
		preflight            bool
		eng                  *gin.Engine
		status               int
		acao, acac, maxAge   string
		expose               string
	}{
		{"same-origin", "GET", "", false, se, 200, "", "", "", ""},
		{"allowed simple", "GET", "https://app.example.com", false, se, 200, "https://app.example.com", "true", "", "X-Total-Count"},
		{"allowed preflight", "OPTIONS", "https://app.example.com", true, se, 204, "https://app.example.com", "true", "600", ""},
		{"disallowed simple", "GET", "https://evil.example.com", false, se, 200, "", "", "", ""},
		{"disallowed preflight", "OPTIONS", "https://evil.example.com", true, se, 403, "", "", "", ""},
		{"wildcard", "GET", "https://any.example.org", false, oe, 200, "*", "", "", ""},
		{"wildcard preflight", "OPTIONS", "https://any.example.org", true, oe, 204, "*", "", "", ""},
		{"plain OPTIONS is not preflight", "OPTIONS", "https://app.example.com", false, se, 200, "https://app.example.com", "true", "", "X-Total-Count"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, "/x", nil)
			if tt.origin != "" {
				req.Header.Set("Origin", tt.origin)
			}
			if tt.preflight {
				req.Header.Set("Access-Control-Request-Method", "PATCH")
			}
			w := do(tt.eng, req)
			h := w.Header()
			if w.Code != tt.status || h.Get("Access-Control-Allow-Origin") != tt.acao ||
				h.Get("Access-Control-Allow-Credentials") != tt.acac || h.Get("Access-Control-Max-Age") != tt.maxAge ||
				h.Get("Access-Control-Expose-Headers") != tt.expose {
				t.Fatalf("status=%d headers=%v", w.Code, h)
			}
			if h.Values("Vary")[0] != "Origin" {
				t.Fatalf("Vary = %v", h.Values("Vary"))
			}
			if tt.preflight && tt.status == 204 && !strings.Contains(h.Get("Access-Control-Allow-Methods"), "PATCH") {
				t.Fatalf("allow-methods = %q", h.Get("Access-Control-Allow-Methods"))
			}
		})
	}
}

func TestBodyLimit(t *testing.T) {
	eng := gin.New()
	eng.Use(BodyLimit(8, onErr))
	eng.POST("/", func(c *gin.Context) {
		if _, err := io.ReadAll(c.Request.Body); err != nil {
			if IsTooLarge(err) {
				onErr(c, http.StatusRequestEntityTooLarge, "Request body too large")
				return
			}
			c.Status(500)
			return
		}
		c.Status(200)
	})
	tests := []struct {
		name    string
		body    string
		chunked bool
		status  int
	}{
		{"within limit", "12345678", false, 200},
		{"declared too large", "123456789", false, 413},
		{"chunked too large", "123456789abc", true, 413},
		{"chunked small", "1234", true, 200},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(tt.body))
			if tt.chunked {
				req.ContentLength = -1
			}
			w := do(eng, req)
			if w.Code != tt.status {
				t.Fatalf("got %d", w.Code)
			}
			if tt.status == 413 && !strings.Contains(w.Body.String(), "too large") {
				t.Fatalf("body %q", w.Body.String())
			}
		})
	}
	if IsTooLarge(io.EOF) || IsTooLarge(fmt.Errorf("wrap: %w", &http.MaxBytesError{Limit: 1})) == false {
		t.Fatal("IsTooLarge misclassifies")
	}
}

func TestRateLimit(t *testing.T) {
	defer goleak.VerifyNone(t)
	l := NewLimiter(RateLimitConfig{RPS: 1, Burst: 2, IdleTTL: 20 * time.Millisecond}, onErr)
	mw := l.Middleware()
	eng := gin.New()
	apiKey, _ := auth.NewAPIKey("k")
	eng.GET("/ip", mw, func(c *gin.Context) { c.Status(200) })
	eng.GET("/sub", auth.Middleware(apiKey, onErr), mw, func(c *gin.Context) { c.Status(200) })

	get := func(path, ip string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.RemoteAddr = ip + ":1234"
		req.Header.Set("X-API-Key", "k")
		return do(eng, req)
	}
	for i, want := range []int{200, 200, 429} {
		if w := get("/ip", "10.0.0.1"); w.Code != want {
			t.Fatalf("request %d: got %d", i, w.Code)
		} else if want == 429 && w.Header().Get("Retry-After") != "1" {
			t.Fatalf("Retry-After = %q", w.Header().Get("Retry-After"))
		}
	}
	if w := get("/ip", "10.0.0.2"); w.Code != 200 {
		t.Fatalf("separate IP should have its own bucket, got %d", w.Code)
	}
	// Authenticated principal is keyed by subject, independent of IP.
	codes := []int{get("/sub", "10.0.0.3").Code, get("/sub", "10.0.0.4").Code, get("/sub", "10.0.0.5").Code}
	if codes[0] != 200 || codes[1] != 200 || codes[2] != 429 {
		t.Fatalf("subject bucket codes %v", codes)
	}
	// Janitor evicts idle keys: after the TTL, 10.0.0.1 gets a fresh full bucket.
	time.Sleep(80 * time.Millisecond)
	if w1, w2 := get("/ip", "10.0.0.1"), get("/ip", "10.0.0.1"); w1.Code != 200 || w2.Code != 200 {
		t.Fatalf("after eviction got %d %d", w1.Code, w2.Code)
	}
	l.Stop()
	l.Stop() // idempotent
}
