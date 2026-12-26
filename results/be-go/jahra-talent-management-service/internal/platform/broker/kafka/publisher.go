package kafka

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/twmb/franz-go/pkg/kerr"
	"github.com/twmb/franz-go/pkg/kgo"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

// Publisher produces records synchronously with an idempotent, acks=all
// producer. It is safe for concurrent use.
type Publisher struct {
	cl *kgo.Client
}

var _ broker.Publisher = (*Publisher)(nil)

// NewPublisher creates the client. Brokers are contacted lazily, so an
// unreachable cluster surfaces as a Publish error, not here.
func NewPublisher(cfg Config) (*Publisher, error) {
	if err := cfg.setDefaults(); err != nil {
		return nil, err
	}
	opts := []kgo.Opt{
		kgo.SeedBrokers(cfg.Brokers...),
		kgo.RequiredAcks(kgo.AllISRAcks()), // also the default with idempotency
		kgo.WithLogger(slogAdapter{cfg.Logger.With("component", "kafka.publisher")}),
	}
	if cfg.ClientID != "" {
		opts = append(opts, kgo.ClientID(cfg.ClientID))
	}
	cl, err := kgo.NewClient(opts...)
	if err != nil {
		return nil, fmt.Errorf("kafka: new client: %w", err)
	}
	return &Publisher{cl: cl}, nil
}

// Publish produces m to topic and waits for acknowledgement. A missing m.ID
// is filled with a UUID; a zero m.Time with the current time.
func (p *Publisher) Publish(ctx context.Context, topic string, m broker.Message) error {
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	if m.Time.IsZero() {
		m.Time = time.Now().UTC()
	}
	if err := p.cl.ProduceSync(ctx, toRecord(topic, m)).FirstErr(); err != nil {
		if errors.Is(err, kerr.MessageTooLarge) || errors.Is(err, kerr.InvalidRecord) || errors.Is(err, kerr.CorruptMessage) {
			err = fmt.Errorf("%w: %w", broker.ErrRejected, err)
		}
		return fmt.Errorf("kafka: produce to %q: %w", topic, err)
	}
	return nil
}

// Close flushes nothing (Publish is synchronous) and closes the client.
func (p *Publisher) Close() error {
	p.cl.Close()
	return nil
}
