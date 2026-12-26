package kafka

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
	"go.uber.org/goleak"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

func TestMain(m *testing.M) { goleak.VerifyTestMain(m) }

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

func TestConfigDefaults(t *testing.T) {
	var c Config
	if err := c.setDefaults(); err == nil {
		t.Fatal("want error")
	}
	c = Config{Brokers: []string{"b:9092"}}
	if err := c.setDefaults(); err != nil || c.Logger == nil {
		t.Fatalf("err=%v logger=%v", err, c.Logger)
	}
}

func TestConsumerConfigDefaults(t *testing.T) {
	b := []string{"b:9092"}
	bad := []ConsumerConfig{
		{},
		{Brokers: b},
		{Brokers: b, Group: "g"},
		{Brokers: b, Group: "g", Topics: []string{"t"}, MaxRetries: -1},
	}
	for i, c := range bad {
		if err := c.setDefaults(); err == nil {
			t.Errorf("case %d: want error", i)
		}
	}
	c := ConsumerConfig{Brokers: b, Group: "g", Topics: []string{"t"}}
	if err := c.setDefaults(); err != nil {
		t.Fatal(err)
	}
	if c.RetryBackoff != time.Second || c.DLTSuffix != ".dlt" || c.Logger == nil {
		t.Fatalf("defaults not applied: %+v", c)
	}
	if dltTopic("orders", c.DLTSuffix) != "orders.dlt" {
		t.Fatal("dlt naming")
	}
}

func TestRecordRoundTrip(t *testing.T) {
	ts := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	m := broker.Message{
		ID: "id-1", Type: "OrderCreated", Key: "order-7", CorrelationID: "corr",
		Headers: map[string]string{broker.HeaderTraceparent: "00-a-b-01", broker.HeaderSchemaVersion: "1", "empty": ""},
		Body:    []byte(`{}`), Time: ts,
	}
	r := toRecord("orders", m)
	if r.Topic != "orders" || string(r.Key) != "order-7" || !r.Timestamp.Equal(ts) {
		t.Fatalf("bad record: %+v", r)
	}
	var keys []string
	for _, h := range r.Headers {
		keys = append(keys, h.Key)
	}
	want := "[message-id correlation-id type content-type schema-version traceparent]"
	if fmt.Sprint(keys) != want {
		t.Fatalf("header order = %v, want %s", keys, want)
	}
	got := fromRecord(r)
	if got.ID != m.ID || got.Type != m.Type || got.Key != m.Key || got.CorrelationID != m.CorrelationID ||
		got.ContentType != broker.DefaultContentType || string(got.Body) != "{}" || !got.Time.Equal(ts) {
		t.Fatalf("round trip mismatch: %+v", got)
	}
	if len(got.Headers) != 2 || got.Headers[broker.HeaderTraceparent] != "00-a-b-01" {
		t.Fatalf("headers: %v", got.Headers)
	}
	if r2 := toRecord("t", broker.Message{ContentType: "text/plain"}); r2.Key != nil || string(r2.Headers[0].Value) != "text/plain" {
		t.Fatalf("keyless record: %+v", r2)
	}
}

func TestDLTRecord(t *testing.T) {
	r := &kgo.Record{
		Topic: "orders", Key: []byte("k"), Value: []byte("v"),
		Headers: []kgo.RecordHeader{{Key: "message-id", Value: []byte("1")}, {Key: broker.HeaderError, Value: []byte("old")}},
	}
	d := dltRecord(r, ".dlt", errors.New("boom"))
	if d.Topic != "orders.dlt" || string(d.Key) != "k" || string(d.Value) != "v" || len(d.Headers) != 2 {
		t.Fatalf("dlt record: %+v", d)
	}
	if d.Headers[0].Key != "message-id" || d.Headers[1].Key != broker.HeaderError || string(d.Headers[1].Value) != "boom" {
		t.Fatalf("dlt headers: %+v", d.Headers)
	}
	if len(r.Headers) != 2 || string(r.Headers[1].Value) != "old" {
		t.Fatal("original record mutated")
	}
}

func TestHandle(t *testing.T) {
	transient := errors.New("transient")
	tests := []struct {
		name      string
		errs      []error // handler result per attempt; last repeats
		dltErr    error
		cancel    bool
		wantCalls int
		wantDLT   bool
		wantErr   bool
	}{
		{name: "success", errs: []error{nil}, wantCalls: 1},
		{name: "succeeds on retry", errs: []error{transient, nil}, wantCalls: 2},
		{name: "exhausted to DLT", errs: []error{transient}, wantCalls: 3, wantDLT: true},
		{name: "permanent to DLT", errs: []error{fmt.Errorf("x: %w", broker.ErrPermanent)}, wantCalls: 1, wantDLT: true},
		{name: "DLT failure is fatal", errs: []error{broker.ErrPermanent}, dltErr: errors.New("down"), wantCalls: 1, wantDLT: true, wantErr: true},
		{name: "shutdown during backoff", errs: []error{transient}, cancel: true, wantCalls: 1, wantErr: true},
		{name: "panic is retried", errs: []error{errPanic, nil}, wantCalls: 2},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var dlt *kgo.Record
			c := &Consumer{
				cfg: ConsumerConfig{MaxRetries: 2, RetryBackoff: time.Millisecond, DLTSuffix: ".dlt"},
				log: quiet,
				produceDLT: func(_ context.Context, r *kgo.Record) error {
					dlt = r
					return tt.dltErr
				},
			}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			if tt.cancel {
				c.cfg.RetryBackoff = time.Hour
				cancel()
			}
			calls := 0
			err := c.handle(ctx, func(ctx context.Context, m broker.Message) error {
				if ctx.Err() != nil {
					t.Error("handler context must not be cancelled")
				}
				if m.ID != "1" {
					t.Errorf("message id %q", m.ID)
				}
				e := tt.errs[min(calls, len(tt.errs)-1)]
				calls++
				if e == errPanic {
					panic("kaboom")
				}
				return e
			}, &kgo.Record{Topic: "orders", Headers: []kgo.RecordHeader{{Key: "message-id", Value: []byte("1")}}})
			if calls != tt.wantCalls || (dlt != nil) != tt.wantDLT || (err != nil) != tt.wantErr {
				t.Fatalf("calls=%d dlt=%v err=%v", calls, dlt != nil, err)
			}
			if dlt != nil && dlt.Topic != "orders.dlt" {
				t.Fatalf("dlt topic %q", dlt.Topic)
			}
		})
	}
}

var errPanic = errors.New("panic sentinel")

func TestSlogAdapter(t *testing.T) {
	var buf bytes.Buffer
	a := slogAdapter{slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug}))}
	if a.Level() != kgo.LogLevelWarn {
		t.Fatal("level")
	}
	for _, l := range []kgo.LogLevel{kgo.LogLevelError, kgo.LogLevelWarn, kgo.LogLevelInfo, kgo.LogLevelDebug} {
		a.Log(l, "msg", "k", "v")
	}
	for _, want := range []string{"level=ERROR", "level=WARN", "level=INFO", "level=DEBUG", "k=v"} {
		if !bytes.Contains(buf.Bytes(), []byte(want)) {
			t.Errorf("missing %q in %s", want, buf.String())
		}
	}
}

// Clients connect lazily; constructing and closing must not leak goroutines.
func TestConstructAndCloseNoLeak(t *testing.T) {
	if _, err := NewPublisher(Config{}); err == nil {
		t.Fatal("want config error")
	}
	if _, err := NewConsumer(ConsumerConfig{}); err == nil {
		t.Fatal("want config error")
	}
	p, err := NewPublisher(Config{Brokers: []string{"127.0.0.1:1"}, ClientID: "test", Logger: quiet})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	if err := p.Publish(ctx, "t", broker.Message{}); err == nil {
		t.Fatal("want produce error without a broker")
	}
	if err := p.Close(); err != nil {
		t.Fatal(err)
	}
	c, err := NewConsumer(ConsumerConfig{Brokers: []string{"127.0.0.1:1"}, Group: "g", Topics: []string{"t"}, Logger: quiet})
	if err != nil {
		t.Fatal(err)
	}
	rctx, rcancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer rcancel()
	if err := c.Run(rctx, func(context.Context, broker.Message) error { return nil }); err != nil {
		t.Fatalf("Run on cancel = %v, want nil", err)
	}
	if err := c.Close(); err != nil {
		t.Fatal(err)
	}
	_ = c.Close() // idempotent
	goleak.VerifyNone(t)
}
