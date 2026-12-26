// Package httpsec provides HTTP hardening middleware: security headers, CORS,
// request body limits and per-key rate limiting.
package httpsec

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"

	"example.com/tmf/jahra-talent-management-service/internal/platform/auth"
)

// OnError renders an error response (same contract as auth.OnError).
type OnError = auth.OnError

func fail(c *gin.Context, onErr OnError, status int, msg string) {
	if onErr == nil {
		c.AbortWithStatus(status)
		return
	}
	onErr(c, status, msg)
	c.Abort()
}

// SecureHeaders sets conservative response headers for a JSON API.
func SecureHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		h := c.Writer.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		h.Del("X-Powered-By")
		c.Next()
	}
}

// CORSConfig configures CORS. Origins are exact "scheme://host[:port]"
// values or "*"; an empty list allows no cross-origin requests.
type CORSConfig struct {
	Origins       []string
	Credentials   bool
	ExposeHeaders []string
	AllowHeaders  []string // default: Accept, Authorization, Content-Type, X-API-Key, X-Request-ID
	AllowMethods  []string // default: GET, POST, PUT, PATCH, DELETE, OPTIONS
	MaxAge        time.Duration
}

// CORS returns a CORS middleware. Preflight requests from allowed origins are
// answered with 204; preflights from other origins get 403.
func CORS(cfg CORSConfig) (gin.HandlerFunc, error) {
	allowed := make(map[string]bool, len(cfg.Origins))
	wildcard := false
	for _, o := range cfg.Origins {
		if o == "*" {
			wildcard = true
			continue
		}
		u, err := url.Parse(o)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" ||
			(u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.User != nil {
			return nil, fmt.Errorf("httpsec: invalid CORS origin %q", o)
		}
		allowed[strings.ToLower(u.Scheme+"://"+u.Host)] = true
	}
	if wildcard && cfg.Credentials {
		return nil, errors.New(`httpsec: CORS credentials cannot be combined with origin "*"`)
	}
	methods := strings.Join(orDefault(cfg.AllowMethods, "GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"), ", ")
	headers := strings.Join(orDefault(cfg.AllowHeaders, "Accept", "Authorization", "Content-Type", "If-Match", "Idempotency-Key", "X-API-Key", "X-Request-ID"), ", ")
	expose := strings.Join(cfg.ExposeHeaders, ", ")
	maxAge := ""
	if cfg.MaxAge > 0 {
		maxAge = strconv.Itoa(int(cfg.MaxAge.Seconds()))
	}

	return func(c *gin.Context) {
		h := c.Writer.Header()
		h.Add("Vary", "Origin")
		origin := c.GetHeader("Origin")
		if origin == "" {
			c.Next()
			return
		}
		preflight := c.Request.Method == http.MethodOptions && c.GetHeader("Access-Control-Request-Method") != ""
		if !wildcard && !allowed[strings.ToLower(origin)] {
			if preflight {
				c.AbortWithStatus(http.StatusForbidden)
				return
			}
			c.Next() // no CORS headers: the browser blocks the response
			return
		}
		if wildcard {
			h.Set("Access-Control-Allow-Origin", "*")
		} else {
			h.Set("Access-Control-Allow-Origin", origin)
		}
		if cfg.Credentials {
			h.Set("Access-Control-Allow-Credentials", "true")
		}
		if preflight {
			h.Add("Vary", "Access-Control-Request-Method")
			h.Add("Vary", "Access-Control-Request-Headers")
			h.Set("Access-Control-Allow-Methods", methods)
			h.Set("Access-Control-Allow-Headers", headers)
			if maxAge != "" {
				h.Set("Access-Control-Max-Age", maxAge)
			}
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		if expose != "" {
			h.Set("Access-Control-Expose-Headers", expose)
		}
		c.Next()
	}, nil
}

func orDefault(v []string, def ...string) []string {
	if len(v) == 0 {
		return def
	}
	return v
}

// BodyLimit caps request bodies at n bytes: a declared Content-Length above n
// is rejected with 413 up front, and the body is wrapped in
// http.MaxBytesReader so chunked uploads fail on read (see IsTooLarge).
func BodyLimit(n int64, onErr OnError) gin.HandlerFunc {
	if n <= 0 {
		panic("httpsec: BodyLimit requires n > 0")
	}
	return func(c *gin.Context) {
		if c.Request.ContentLength > n {
			fail(c, onErr, http.StatusRequestEntityTooLarge, "Request body too large")
			return
		}
		if c.Request.Body != nil {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, n)
		}
		c.Next()
	}
}

// Deadline gives a request d to finish. What it was doing in the database is then
// rolled back, so a client that waits longer than d knows nothing was stored.
func Deadline(d time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), d)
		defer cancel()
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	}
}

// IsTooLarge reports whether err came from a body exceeding BodyLimit.
func IsTooLarge(err error) bool {
	var mbe *http.MaxBytesError
	return errors.As(err, &mbe)
}

// RateLimitConfig configures a Limiter.
type RateLimitConfig struct {
	RPS   float64 // sustained requests per second per key (required, > 0)
	Burst int     // bucket size; default max(1, ceil(RPS))
	// Key groups requests; default is the authenticated principal subject,
	// falling back to the client IP for anonymous callers.
	Key     func(*gin.Context) string
	IdleTTL time.Duration // evict keys idle this long; default 10m
}

type bucket struct {
	lim  *rate.Limiter
	seen time.Time
}

// Limiter is a token bucket per key. Install Middleware behind authentication, so
// callers are counted by who they are, and ask Allow where a request ends before that.
type Limiter struct {
	cfg     RateLimitConfig
	onErr   OnError
	mu      sync.Mutex
	buckets map[string]*bucket
	stop    func()
}

// NewLimiter returns a limiter that answers 429 with Retry-After. Stop ends the
// janitor goroutine evicting idle keys.
func NewLimiter(cfg RateLimitConfig, onErr OnError) *Limiter {
	if cfg.RPS <= 0 {
		panic("httpsec: a Limiter requires RPS > 0")
	}
	if cfg.Burst <= 0 {
		cfg.Burst = max(1, int(math.Ceil(cfg.RPS)))
	}
	if cfg.Key == nil {
		cfg.Key = defaultKey
	}
	if cfg.IdleTTL <= 0 {
		cfg.IdleTTL = 10 * time.Minute
	}

	l := &Limiter{cfg: cfg, onErr: onErr, buckets: map[string]*bucket{}}
	done := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		t := time.NewTicker(max(cfg.IdleTTL/2, time.Millisecond))
		defer t.Stop()
		for {
			select {
			case <-done:
				return
			case now := <-t.C:
				l.mu.Lock()
				for k, b := range l.buckets {
					if now.Sub(b.seen) > cfg.IdleTTL {
						delete(l.buckets, k)
					}
				}
				l.mu.Unlock()
			}
		}
	}()
	var once sync.Once
	l.stop = func() { once.Do(func() { close(done); wg.Wait() }) }
	return l
}

// Stop ends the background work; it may be called more than once.
func (l *Limiter) Stop() { l.stop() }

// Allow counts the request. Over the limit it answers 429 and returns false.
func (l *Limiter) Allow(c *gin.Context) bool {
	key, now := l.cfg.Key(c), time.Now()
	l.mu.Lock()
	b := l.buckets[key]
	if b == nil {
		b = &bucket{lim: rate.NewLimiter(rate.Limit(l.cfg.RPS), l.cfg.Burst)}
		l.buckets[key] = b
	}
	b.seen = now
	res := b.lim.ReserveN(now, 1)
	delay := res.DelayFrom(now)
	if delay > 0 {
		res.CancelAt(now)
	}
	l.mu.Unlock()
	if delay > 0 {
		c.Header("Retry-After", strconv.Itoa(int(math.Ceil(delay.Seconds()))))
		fail(c, l.onErr, http.StatusTooManyRequests, "Too many requests")
		return false
	}
	return true
}

// Middleware lets a request through while its caller is within the limit.
func (l *Limiter) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if l.Allow(c) {
			c.Next()
		}
	}
}

func defaultKey(c *gin.Context) string {
	if p, ok := auth.FromContext(c); ok && p.Subject != "" && p.Subject != auth.AnonymousSubject {
		return "sub:" + p.Subject
	}
	return "ip:" + c.ClientIP()
}
