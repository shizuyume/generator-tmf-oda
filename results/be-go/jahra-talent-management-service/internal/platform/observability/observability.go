// Package observability provides structured logging, request and correlation
// ids, panic recovery, Prometheus metrics and OpenTelemetry tracing. Nothing here
// logs headers, bodies or query strings: they may carry credentials or personal
// data.
package observability

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"regexp"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"gorm.io/gorm"
)

// NewLogger builds the process logger.
func NewLogger(level, format string) *slog.Logger {
	var lv slog.Level
	_ = lv.UnmarshalText([]byte(level))
	opts := &slog.HandlerOptions{Level: lv}
	var h slog.Handler = slog.NewJSONHandler(os.Stdout, opts)
	if strings.EqualFold(format, "text") {
		h = slog.NewTextHandler(os.Stdout, opts)
	}
	return slog.New(contextHandler{h})
}

type ctxKey int

const (
	requestIDKey ctxKey = iota
	correlationIDKey
)

// RequestIDFrom returns the request id stored by RequestID.
func RequestIDFrom(ctx context.Context) string { s, _ := ctx.Value(requestIDKey).(string); return s }

// CorrelationIDFrom returns the correlation id stored by RequestID.
func CorrelationIDFrom(ctx context.Context) string {
	s, _ := ctx.Value(correlationIDKey).(string)
	return s
}

// WithCorrelationID stores a correlation id (used by consumers and workers).
func WithCorrelationID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, correlationIDKey, id)
}

var safeID = regexp.MustCompile(`^[A-Za-z0-9._:\-]{1,128}$`)

// RequestID takes X-Request-ID / X-Correlation-ID from the request when they are
// well formed (anything else is replaced, so ids cannot inject into logs) and
// echoes them on the response.
func RequestID() gin.HandlerFunc {
	return func(c *gin.Context) {
		rid := c.GetHeader("X-Request-ID")
		if !safeID.MatchString(rid) {
			rid = uuid.NewString()
		}
		cid := c.GetHeader("X-Correlation-ID")
		if !safeID.MatchString(cid) {
			cid = rid
		}
		ctx := context.WithValue(c.Request.Context(), requestIDKey, rid)
		ctx = context.WithValue(ctx, correlationIDKey, cid)
		c.Request = c.Request.WithContext(ctx)
		c.Header("X-Request-ID", rid)
		c.Header("X-Correlation-ID", cid)
		c.Next()
	}
}

// contextHandler adds request_id and correlation_id to every record logged with
// a request context.
type contextHandler struct{ slog.Handler }

func (h contextHandler) Handle(ctx context.Context, r slog.Record) error {
	if id := RequestIDFrom(ctx); id != "" {
		r.AddAttrs(slog.String("request_id", id))
	}
	if id := CorrelationIDFrom(ctx); id != "" {
		r.AddAttrs(slog.String("correlation_id", id))
	}
	return h.Handler.Handle(ctx, r)
}

func (h contextHandler) WithAttrs(a []slog.Attr) slog.Handler {
	return contextHandler{h.Handler.WithAttrs(a)}
}
func (h contextHandler) WithGroup(n string) slog.Handler {
	return contextHandler{h.Handler.WithGroup(n)}
}

// AccessLog logs one line per request: method, route template, status, latency, who
// (as user says) and which record. Probes are logged at debug level only.
func AccessLog(log *slog.Logger, user func(context.Context) string) gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		route := c.FullPath()
		if route == "" {
			route = "unmatched"
		}
		level := slog.LevelInfo
		switch route {
		case "/live", "/ready", "/health", "/metrics":
			level = slog.LevelDebug
		}
		attrs := []any{"method", c.Request.Method, "route", route,
			"status", c.Writer.Status(), "latency_ms", time.Since(start).Milliseconds()}
		ctx := c.Request.Context()
		if u := user(ctx); u != "" {
			attrs = append(attrs, "user", u)
		}
		if id := recordID(c); id != "" {
			attrs = append(attrs, "record_id", id)
		}
		log.Log(ctx, level, "http request", attrs...)
	}
}

// recordID is the record a request was about; that of a new one is in its Location.
func recordID(c *gin.Context) string {
	id := c.Param("id")
	if c.Writer.Status() == http.StatusCreated {
		if l := c.Writer.Header().Get("Location"); l != "" {
			id = l[strings.LastIndex(l, "/")+1:]
		}
	}
	return id[:min(len(id), 100)]
}

// Recover turns a panic into a 500 rendered by onPanic and logs the value and where
// it came from.
func Recover(log *slog.Logger, onPanic func(*gin.Context)) gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			if v := recover(); v != nil {
				log.ErrorContext(c.Request.Context(), "panic", "value", v, "route", c.FullPath(), "stack", string(debug.Stack()))
				onPanic(c)
			}
		}()
		c.Next()
	}
}

// Metrics holds the Prometheus registry and HTTP instruments.
type Metrics struct {
	Registry *prometheus.Registry
	requests *prometheus.HistogramVec
	// What waits for delivery and what was given up: alert on the latter.
	EventsPending, EventsDead, DeliveriesPending, DeliveriesDead prometheus.Gauge
}

// NewMetrics registers process, Go runtime and HTTP metrics.
func NewMetrics(service string) *Metrics {
	reg := prometheus.NewRegistry()
	reg.MustRegister(collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}))
	m := &Metrics{
		Registry: reg,
		requests: prometheus.NewHistogramVec(prometheus.HistogramOpts{
			Name: "http_request_duration_seconds", Help: "HTTP request latency by route and status.",
			ConstLabels: prometheus.Labels{"service": service}, Buckets: prometheus.DefBuckets,
		}, []string{"method", "route", "status"}),
	}
	gauge := func(name, help string) prometheus.Gauge {
		g := prometheus.NewGauge(prometheus.GaugeOpts{Name: name, Help: help, ConstLabels: prometheus.Labels{"service": service}})
		reg.MustRegister(g)
		return g
	}
	m.EventsPending = gauge("outbox_pending_events", "Events waiting for the broker.")
	m.EventsDead = gauge("outbox_dead_events", "Events the broker kept refusing (events requeue).")
	m.DeliveriesPending = gauge("webhook_pending_deliveries", "Notifications waiting for a hub subscriber.")
	m.DeliveriesDead = gauge("webhook_dead_deliveries", "Notifications given up because the subscriber stayed away (events requeue).")
	reg.MustRegister(m.requests)
	return m
}

// WatchDB adds the state of the connection pool.
func (m *Metrics) WatchDB(db *gorm.DB, name string) error {
	pool, err := db.DB()
	if err != nil {
		return err
	}
	return m.Registry.Register(collectors.NewDBStatsCollector(pool, name))
}

// Middleware records request latency; the route label is the route template so
// ids in paths do not explode cardinality.
func (m *Metrics) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		route := c.FullPath()
		if route == "" {
			route = "unmatched"
		}
		m.requests.WithLabelValues(knownMethod(c.Request.Method), route, strconv.Itoa(c.Writer.Status())).Observe(time.Since(start).Seconds())
	}
}

// knownMethod keeps made-up method names, which anyone can send, from becoming
// time series of their own and eating up memory.
func knownMethod(m string) string {
	switch m {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions:
		return m
	}
	return "other"
}

// Handler serves /metrics.
func (m *Metrics) Handler() gin.HandlerFunc { return gin.WrapH(m.HTTPHandler()) }

// HTTPHandler is the same for a server of its own (METRICS_PORT).
func (m *Metrics) HTTPHandler() http.Handler {
	return promhttp.HandlerFor(m.Registry, promhttp.HandlerOpts{})
}
