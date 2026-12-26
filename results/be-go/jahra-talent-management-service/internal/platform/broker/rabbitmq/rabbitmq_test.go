package rabbitmq

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"sync"
	"testing"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"go.uber.org/goleak"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

func TestMain(m *testing.M) { goleak.VerifyTestMain(m) }

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

func TestConfigDefaults(t *testing.T) {
	var c Config
	if err := c.setDefaults(); err == nil {
		t.Fatal("want error for empty URL")
	}
	c = Config{URL: "amqp://x"}
	if err := c.setDefaults(); err != nil {
		t.Fatal(err)
	}
	if c.ConfirmTimeout != 5*time.Second || c.ReconnectDelay != 2*time.Second || c.Logger == nil {
		t.Fatalf("defaults not applied: %+v", c)
	}
}

func TestConsumerConfigDefaults(t *testing.T) {
	bad := []ConsumerConfig{
		{},
		{URL: "u"},
		{URL: "u", Exchange: "e"},
		{URL: "u", Exchange: "e", Queue: "q", MaxRetries: -1},
		{URL: "u", Exchange: "e", Queue: "q", Prefetch: -1},
	}
	for i, c := range bad {
		if err := c.setDefaults(); err == nil {
			t.Errorf("case %d: want error", i)
		}
	}
	c := ConsumerConfig{URL: "u", Exchange: "e", Queue: "q"}
	if err := c.setDefaults(); err != nil {
		t.Fatal(err)
	}
	if c.Prefetch != 10 || c.RetryDelay != time.Second || len(c.BindingKeys) != 1 || c.BindingKeys[0] != "#" || c.Logger == nil {
		t.Fatalf("defaults not applied: %+v", c)
	}
	if dlxName("q") != "q.dlx" || dlqName("q") != "q.dlq" {
		t.Fatal("dead-letter naming")
	}
}

func TestPublishingRoundTrip(t *testing.T) {
	ts := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	m := broker.Message{
		ID: "id-1", Type: "OrderCreated", Key: "order-7", CorrelationID: "corr",
		Headers: map[string]string{broker.HeaderTraceparent: "00-abc-def-01", broker.HeaderSchemaVersion: "1"},
		Body:    []byte(`{}`), Time: ts,
	}
	p := toPublishing(m)
	if p.ContentType != broker.DefaultContentType || p.DeliveryMode != amqp.Persistent ||
		p.MessageId != "id-1" || p.CorrelationId != "corr" || p.Type != "OrderCreated" || !p.Timestamp.Equal(ts) {
		t.Fatalf("bad publishing: %+v", p)
	}
	d := amqp.Delivery{
		Headers: p.Headers, ContentType: p.ContentType, MessageId: p.MessageId, CorrelationId: p.CorrelationId,
		Timestamp: p.Timestamp, Type: p.Type, Body: p.Body,
	}
	d.Headers["x-death"] = []any{amqp.Table{"count": int64(1)}}
	d.Headers[broker.HeaderRetryCount] = int32(2)
	d.Headers["n"] = int64(3)
	got := fromDelivery(d)
	if got.ID != m.ID || got.Type != m.Type || got.Key != m.Key || got.CorrelationID != m.CorrelationID ||
		string(got.Body) != "{}" || !got.Time.Equal(ts) {
		t.Fatalf("round trip mismatch: %+v", got)
	}
	want := map[string]string{broker.HeaderTraceparent: "00-abc-def-01", broker.HeaderSchemaVersion: "1", "n": "3"}
	if fmt.Sprint(got.Headers) != fmt.Sprint(want) {
		t.Fatalf("headers = %v, want %v", got.Headers, want)
	}

	if m2 := fromDelivery(amqp.Delivery{RoutingKey: "rk"}); m2.Type != "rk" {
		t.Fatalf("type fallback to routing key: %q", m2.Type)
	}
	if p2 := toPublishing(broker.Message{ContentType: "text/plain"}); p2.ContentType != "text/plain" {
		t.Fatal("explicit content type overridden")
	}
}

func TestRetryCount(t *testing.T) {
	for _, tc := range []struct {
		v    any
		want int
	}{{nil, 0}, {int(1), 1}, {int16(2), 2}, {int32(3), 3}, {int64(4), 4}, {"5", 5}, {"x", 0}, {1.5, 0}} {
		h := amqp.Table{}
		if tc.v != nil {
			h[broker.HeaderRetryCount] = tc.v
		}
		if got := retryCount(h); got != tc.want {
			t.Errorf("retryCount(%#v) = %d, want %d", tc.v, got, tc.want)
		}
	}
}

func TestRetryPublishing(t *testing.T) {
	d := amqp.Delivery{
		Headers: amqp.Table{"a": "b", broker.HeaderRetryCount: int32(1)}, RoutingKey: "OrderCreated",
		MessageId: "m", Body: []byte("x"),
	}
	p := retryPublishing(d, "boom")
	if p.Headers[broker.HeaderRetryCount] != int32(2) || p.Headers[broker.HeaderError] != "boom" || p.Headers["a"] != "b" {
		t.Fatalf("headers: %v", p.Headers)
	}
	if p.Type != "OrderCreated" || p.MessageId != "m" || p.DeliveryMode != amqp.Persistent {
		t.Fatalf("props: %+v", p)
	}
	if d.Headers[broker.HeaderRetryCount] != int32(1) {
		t.Fatal("original headers mutated")
	}
}

// fakeAck records how a delivery was settled.
type fakeAck struct {
	mu      sync.Mutex
	acked   bool
	nacked  bool
	requeue bool
}

func (f *fakeAck) Ack(uint64, bool) error { f.mu.Lock(); f.acked = true; f.mu.Unlock(); return nil }
func (f *fakeAck) Nack(_ uint64, _ bool, requeue bool) error {
	f.mu.Lock()
	f.nacked, f.requeue = true, requeue
	f.mu.Unlock()
	return nil
}
func (f *fakeAck) Reject(uint64, bool) error { return errors.New("unused") }

func TestProcess(t *testing.T) {
	transient := errors.New("transient")
	tests := []struct {
		name        string
		handlerErr  error
		retries     int32
		retryErr    error
		cancelled   bool
		wantAck     bool
		wantNack    bool
		wantRequeue bool
		wantRetry   bool
	}{
		{name: "success acks", wantAck: true},
		{name: "transient retried then acked", handlerErr: transient, wantAck: true, wantRetry: true},
		{name: "permanent dead-letters", handlerErr: fmt.Errorf("x: %w", broker.ErrPermanent), wantNack: true},
		{name: "exhausted dead-letters", handlerErr: transient, retries: 2, wantNack: true},
		{name: "republish failure requeues", handlerErr: transient, retryErr: errors.New("down"), wantNack: true, wantRequeue: true, wantRetry: true},
		{name: "shutdown during delay requeues", handlerErr: transient, cancelled: true, wantNack: true, wantRequeue: true},
		{name: "panic is a transient error", handlerErr: errPanic, wantAck: true, wantRetry: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var retried bool
			c := &Consumer{
				cfg: ConsumerConfig{MaxRetries: 2, RetryDelay: time.Millisecond},
				log: quiet,
				retry: func(_ context.Context, p amqp.Publishing) error {
					retried = true
					if p.Headers[broker.HeaderRetryCount] != tt.retries+1 {
						t.Errorf("retry count header = %v", p.Headers[broker.HeaderRetryCount])
					}
					return tt.retryErr
				},
			}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			if tt.cancelled {
				c.cfg.RetryDelay = time.Hour
				cancel()
			}
			ack := &fakeAck{}
			d := amqp.Delivery{Acknowledger: ack, Headers: amqp.Table{broker.HeaderRetryCount: tt.retries}}
			c.process(ctx, func(ctx context.Context, _ broker.Message) error {
				if ctx.Err() != nil {
					t.Error("handler context must not be cancelled")
				}
				if tt.handlerErr == errPanic {
					panic("kaboom")
				}
				return tt.handlerErr
			}, d)
			if ack.acked != tt.wantAck || ack.nacked != tt.wantNack || ack.requeue != tt.wantRequeue || retried != tt.wantRetry {
				t.Fatalf("acked=%v nacked=%v requeue=%v retried=%v", ack.acked, ack.nacked, ack.requeue, retried)
			}
		})
	}
}

var errPanic = errors.New("panic sentinel")

func TestConstructorsFailWithoutLeaks(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Port 1 on loopback refuses connections immediately.
	p, err := NewPublisher(ctx, Config{URL: "amqp://guest:guest@127.0.0.1:1/", Logger: quiet})
	if err != nil {
		t.Fatalf("a broker that is down must not keep the service from starting: %v", err)
	}
	if err := p.Publish(ctx, "x", broker.Message{}); !errors.Is(err, ErrNotConnected) || errors.Is(err, broker.ErrRejected) {
		t.Fatalf("publish while the broker is down: %v", err)
	}
	if err := p.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPublisher(ctx, Config{URL: "http://nonsense", Logger: quiet}); err == nil {
		t.Fatal("want URL error")
	}
	if _, err := NewConsumer(ConsumerConfig{URL: "amqp://guest:guest@127.0.0.1:1/", Exchange: "e", Queue: "q", Logger: quiet}); err == nil {
		t.Fatal("want dial error")
	}
	if _, err := NewPublisher(ctx, Config{}); err == nil {
		t.Fatal("want config error")
	}
	if _, err := NewConsumer(ConsumerConfig{}); err == nil {
		t.Fatal("want config error")
	}
	cancelled, cancel2 := context.WithCancel(context.Background())
	cancel2()
	if _, err := NewPublisher(cancelled, Config{URL: "amqp://x"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("want context.Canceled, got %v", err)
	}
	goleak.VerifyNone(t)
}

func TestPublishWhileDisconnected(t *testing.T) {
	p := &Publisher{declared: map[string]bool{}, stop: make(chan struct{}), done: make(chan struct{})}
	close(p.done) // no supervisor running
	if err := p.Publish(context.Background(), "x", broker.Message{}); !errors.Is(err, ErrNotConnected) {
		t.Fatalf("got %v", err)
	}
	if err := p.Close(); err != nil {
		t.Fatal(err)
	}
	if err := p.Close(); err != nil { // idempotent
		t.Fatal(err)
	}
}
