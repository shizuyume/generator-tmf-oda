//go:build integration

package rabbitmq

import (
	"context"
	"errors"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

// Run with: RABBITMQ_URL=amqp://guest:guest@localhost:5672/ go test -tags integration ./...
func brokerURL(t *testing.T) string {
	u := os.Getenv("RABBITMQ_URL")
	if u == "" {
		t.Skip("RABBITMQ_URL not set")
	}
	return u
}

func TestIntegrationPublishConsumeRetryDLQ(t *testing.T) {
	url := brokerURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	suffix := uuid.NewString()[:8]
	exchange, queue := "it.events."+suffix, "it.q."+suffix

	c, err := NewConsumer(ConsumerConfig{
		URL: url, Exchange: exchange, Queue: queue, BindingKeys: []string{"Order.*"},
		MaxRetries: 2, RetryDelay: 50 * time.Millisecond, Logger: quiet,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	t.Cleanup(func() { // best-effort topology cleanup
		_, _ = c.ch.QueueDelete(queue, false, false, false)
		_, _ = c.ch.QueueDelete(dlqName(queue), false, false, false)
		_ = c.ch.ExchangeDelete(dlxName(queue), false, false)
		_ = c.ch.ExchangeDelete(exchange, false, false)
	})

	p, err := NewPublisher(ctx, Config{URL: url, Logger: quiet})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()

	okMsg := broker.Message{ID: "ok", Type: "Order.Created", Key: "o1", Body: []byte(`{}`),
		Headers: map[string]string{broker.HeaderTraceparent: "00-a-b-01"}}
	badMsg := broker.Message{ID: "bad", Type: "Order.Created", Body: []byte(`{}`)}
	for _, m := range []broker.Message{okMsg, badMsg} {
		if err := p.Publish(ctx, exchange, m); err != nil {
			t.Fatal(err)
		}
	}

	var badCalls atomic.Int32
	got := make(chan broker.Message, 1)
	runCtx, stop := context.WithCancel(ctx)
	done := make(chan error, 1)
	go func() {
		done <- c.Run(runCtx, func(_ context.Context, m broker.Message) error {
			if m.ID == "bad" {
				badCalls.Add(1)
				return errors.New("always fails")
			}
			got <- m
			return nil
		})
	}()

	select {
	case m := <-got:
		if m.Key != "o1" || m.Headers[broker.HeaderTraceparent] != "00-a-b-01" {
			t.Fatalf("unexpected message %+v", m)
		}
	case <-ctx.Done():
		t.Fatal("timed out waiting for message")
	}
	// 1 attempt + 2 retries, then dead-lettered.
	for badCalls.Load() < 3 && ctx.Err() == nil {
		time.Sleep(20 * time.Millisecond)
	}
	var dlqDepth int
	for ctx.Err() == nil {
		q, err := c.ch.QueueDeclarePassive(dlqName(queue), true, false, false, false, nil)
		if err != nil {
			t.Fatal(err)
		}
		if dlqDepth = q.Messages; dlqDepth == 1 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if n := badCalls.Load(); n != 3 || dlqDepth != 1 {
		t.Fatalf("bad handler calls = %d, dlq depth = %d", n, dlqDepth)
	}
	stop()
	if err := <-done; err != nil {
		t.Fatalf("Run = %v", err)
	}
}
