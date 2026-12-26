//go:build integration

package kafka

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

// Run with: KAFKA_BROKERS=localhost:9092 go test -tags integration ./...
func brokers(t *testing.T) []string {
	b := os.Getenv("KAFKA_BROKERS")
	if b == "" {
		t.Skip("KAFKA_BROKERS not set")
	}
	return strings.Split(b, ",")
}

func createTopics(t *testing.T, ctx context.Context, seeds []string, topics ...string) {
	cl, err := kgo.NewClient(kgo.SeedBrokers(seeds...))
	if err != nil {
		t.Fatal(err)
	}
	defer cl.Close()
	req := kmsg.NewPtrCreateTopicsRequest()
	for _, name := range topics {
		rt := kmsg.NewCreateTopicsRequestTopic()
		rt.Topic, rt.NumPartitions, rt.ReplicationFactor = name, 1, -1
		req.Topics = append(req.Topics, rt)
	}
	resp, err := req.RequestWith(ctx, cl)
	if err != nil {
		t.Fatal(err)
	}
	for _, rt := range resp.Topics {
		if rt.ErrorCode != 0 && rt.ErrorCode != 36 { // 36 = TOPIC_ALREADY_EXISTS
			t.Fatalf("create topic %s: error code %d", rt.Topic, rt.ErrorCode)
		}
	}
}

func TestIntegrationPublishConsumeDLT(t *testing.T) {
	seeds := brokers(t)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	topic := "it.orders." + uuid.NewString()[:8]
	createTopics(t, ctx, seeds, topic, topic+".dlt")

	p, err := NewPublisher(Config{Brokers: seeds, ClientID: "it", Logger: quiet})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	for _, m := range []broker.Message{
		{ID: "ok", Type: "OrderCreated", Key: "o1", Body: []byte(`{}`)},
		{ID: "bad", Type: "OrderCreated", Key: "o1", Body: []byte(`{}`)},
	} {
		if err := p.Publish(ctx, topic, m); err != nil {
			t.Fatal(err)
		}
	}

	c, err := NewConsumer(ConsumerConfig{
		Brokers: seeds, Group: "it-" + topic, Topics: []string{topic},
		MaxRetries: 1, RetryBackoff: 10 * time.Millisecond, Logger: quiet,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	runCtx, stop := context.WithCancel(ctx)
	done := make(chan error, 1)
	seen := make(chan string, 4)
	go func() {
		done <- c.Run(runCtx, func(_ context.Context, m broker.Message) error {
			seen <- m.ID
			if m.ID == "bad" {
				return errors.New("always fails")
			}
			return nil
		})
	}()

	dlt, err := kgo.NewClient(kgo.SeedBrokers(seeds...), kgo.ConsumeTopics(topic+".dlt"),
		kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()))
	if err != nil {
		t.Fatal(err)
	}
	defer dlt.Close()
	var rec *kgo.Record
	for rec == nil && ctx.Err() == nil {
		dlt.PollFetches(ctx).EachRecord(func(r *kgo.Record) { rec = r })
	}
	if rec == nil {
		t.Fatal("no dead-letter record")
	}
	m := fromRecord(rec)
	if m.ID != "bad" || m.Key != "o1" || m.Headers[broker.HeaderError] != "always fails" {
		t.Fatalf("dead-letter record = %+v", m)
	}
	stop()
	if err := <-done; err != nil {
		t.Fatalf("Run = %v", err)
	}
	close(seen)
	var ids []string
	for id := range seen {
		ids = append(ids, id)
	}
	if strings.Join(ids, ",") != "ok,bad,bad" {
		t.Fatalf("handler calls = %v", ids)
	}
}
