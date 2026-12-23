package observability

import (
	"context"
	"os"

	"github.com/gin-gonic/gin"
	"go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	semconv "go.opentelemetry.io/otel/semconv/v1.26.0"
	"go.opentelemetry.io/otel/trace"
	"gorm.io/gorm"
)

// SetupTracing installs a tracer provider exporting OTLP over HTTP when
// OTEL_EXPORTER_OTLP_ENDPOINT (or ..._TRACES_ENDPOINT) is set; the exporter reads
// the standard OTEL_* variables. Without an endpoint tracing is a no-op, but W3C
// trace context is still propagated. The returned function flushes on shutdown.
func SetupTracing(ctx context.Context, service string) (func(context.Context) error, error) {
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(propagation.TraceContext{}, propagation.Baggage{}))
	if os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") == "" && os.Getenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT") == "" {
		return func(context.Context) error { return nil }, nil
	}
	exp, err := otlptracehttp.New(ctx)
	if err != nil {
		return nil, err
	}
	res, err := resource.Merge(resource.Default(), resource.NewWithAttributes(semconv.SchemaURL, semconv.ServiceName(service)))
	if err != nil {
		return nil, err
	}
	tp := sdktrace.NewTracerProvider(sdktrace.WithBatcher(exp), sdktrace.WithResource(res))
	otel.SetTracerProvider(tp)
	return tp.Shutdown, nil
}

// TraceMiddleware creates a server span per request.
func TraceMiddleware(service string) gin.HandlerFunc { return otelgin.Middleware(service) }

// InstrumentGORM opens a client span around every GORM operation. Only the
// statement text and table are recorded, never bind values.
func InstrumentGORM(db *gorm.DB) error {
	tracer := otel.Tracer("gorm")
	type spanKey struct{}
	before := func(op string) func(*gorm.DB) {
		return func(tx *gorm.DB) {
			ctx, span := tracer.Start(tx.Statement.Context, "gorm."+op, trace.WithSpanKind(trace.SpanKindClient))
			tx.Statement.Context = context.WithValue(ctx, spanKey{}, span)
		}
	}
	after := func(tx *gorm.DB) {
		span, ok := tx.Statement.Context.Value(spanKey{}).(trace.Span)
		if !ok {
			return
		}
		span.SetAttributes(attribute.String("db.system", "postgresql"), attribute.String("db.sql.table", tx.Statement.Table),
			attribute.String("db.statement", tx.Statement.SQL.String()), attribute.Int64("db.rows_affected", tx.Statement.RowsAffected))
		if tx.Error != nil && tx.Error != gorm.ErrRecordNotFound {
			span.RecordError(tx.Error)
			span.SetStatus(codes.Error, tx.Error.Error())
		}
		span.End()
	}
	cb := db.Callback()
	for _, reg := range []error{
		cb.Create().Before("gorm:create").Register("otel:before_create", before("create")),
		cb.Create().After("gorm:create").Register("otel:after_create", after),
		cb.Query().Before("gorm:query").Register("otel:before_query", before("query")),
		cb.Query().After("gorm:query").Register("otel:after_query", after),
		cb.Update().Before("gorm:update").Register("otel:before_update", before("update")),
		cb.Update().After("gorm:update").Register("otel:after_update", after),
		cb.Delete().Before("gorm:delete").Register("otel:before_delete", before("delete")),
		cb.Delete().After("gorm:delete").Register("otel:after_delete", after),
		cb.Raw().Before("gorm:raw").Register("otel:before_raw", before("raw")),
		cb.Raw().After("gorm:raw").Register("otel:after_raw", after),
		cb.Row().Before("gorm:row").Register("otel:before_row", before("row")),
		cb.Row().After("gorm:row").Register("otel:after_row", after),
	} {
		if reg != nil {
			return reg
		}
	}
	return nil
}
