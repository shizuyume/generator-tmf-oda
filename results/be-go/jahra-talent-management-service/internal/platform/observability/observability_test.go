package observability

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestRequestIDSanitised(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	var seen string
	r.Use(RequestID())
	r.GET("/", func(c *gin.Context) { seen = RequestIDFrom(c.Request.Context()) })

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("X-Request-ID", "abc-123")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if seen != "abc-123" || w.Header().Get("X-Correlation-ID") != "abc-123" {
		t.Fatalf("kept id: seen=%q", seen)
	}

	req = httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("X-Request-ID", "bad\nid")
	r.ServeHTTP(httptest.NewRecorder(), req)
	if strings.Contains(seen, "\n") || seen == "" {
		t.Fatalf("unsafe id kept: %q", seen)
	}
}

func TestMetricsAndRecover(t *testing.T) {
	gin.SetMode(gin.TestMode)
	m := NewMetrics("svc")
	r := gin.New()
	r.Use(m.Middleware(), Recover(NewLogger("error", "json"), func(c *gin.Context) { c.AbortWithStatus(500) }))
	r.GET("/boom", func(*gin.Context) { panic("x") })
	r.GET("/metrics", m.Handler())
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/boom", nil))
	if w.Code != 500 {
		t.Fatalf("panic status %d", w.Code)
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if !strings.Contains(w.Body.String(), `route="/boom"`) {
		t.Fatal("request metric missing")
	}
	for i := range 10000 {
		r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(fmt.Sprintf("M%d", i), "/nowhere", nil))
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if n := strings.Count(w.Body.String(), `http_request_duration_seconds_count{`); n != 3 {
		t.Fatalf("made-up methods became %d series", n)
	}
}
