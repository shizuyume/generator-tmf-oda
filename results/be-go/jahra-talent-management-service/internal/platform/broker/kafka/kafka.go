// Package kafka implements broker.Publisher and broker.Consumer on Apache
// Kafka using github.com/twmb/franz-go (kgo).
//
// Publishing is synchronous (ProduceSync) with the idempotent producer and
// acks=all, so a nil error means the record is replicated. Message.Key is the
// record key (partitioning/ordering); ID, CorrelationID, Type and ContentType
// travel as headers next to Message.Headers.
//
// Consuming is at-least-once: auto-commit is disabled and offsets are
// committed only after every record of a polled batch has been handled
// (successfully, or dead-lettered to "<topic><DLTSuffix>"). Records are
// processed sequentially in partition order; a failing record is retried in
// place with backoff, which holds back its partition. Handlers must be
// idempotent on Message.ID. Rebalances are blocked while a batch is being
// processed, so keep MaxRetries*RetryBackoff well below the group's rebalance
// timeout (default 60s).
package kafka

import (
	"context"
	"errors"
	"log/slog"
	"maps"
	"slices"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

// Config configures a Publisher.
type Config struct {
	Brokers  []string
	ClientID string
	Logger   *slog.Logger
}

func (c *Config) setDefaults() error {
	if len(c.Brokers) == 0 {
		return errors.New("kafka: Brokers is required")
	}
	if c.Logger == nil {
		c.Logger = slog.Default()
	}
	return nil
}

// ConsumerConfig configures a Consumer.
type ConsumerConfig struct {
	Brokers      []string
	Group        string
	Topics       []string
	MaxRetries   int           // in-place retries before dead-lettering
	RetryBackoff time.Duration // default 1s
	DLTSuffix    string        // default ".dlt"
	Logger       *slog.Logger
}

func (c *ConsumerConfig) setDefaults() error {
	switch {
	case len(c.Brokers) == 0:
		return errors.New("kafka: Brokers is required")
	case c.Group == "":
		return errors.New("kafka: Group is required")
	case len(c.Topics) == 0:
		return errors.New("kafka: Topics is required")
	case c.MaxRetries < 0:
		return errors.New("kafka: MaxRetries must be >= 0")
	}
	if c.RetryBackoff <= 0 {
		c.RetryBackoff = time.Second
	}
	if c.DLTSuffix == "" {
		c.DLTSuffix = ".dlt"
	}
	if c.Logger == nil {
		c.Logger = slog.Default()
	}
	return nil
}

func dltTopic(topic, suffix string) string { return topic + suffix }

// toRecord maps a Message to a Kafka record. Envelope headers come first,
// then user headers in sorted order (deterministic).
func toRecord(topic string, m broker.Message) *kgo.Record {
	ct := m.ContentType
	if ct == "" {
		ct = broker.DefaultContentType
	}
	hs := make([]kgo.RecordHeader, 0, len(m.Headers)+4)
	add := func(k, v string) {
		if v != "" {
			hs = append(hs, kgo.RecordHeader{Key: k, Value: []byte(v)})
		}
	}
	add(broker.HeaderMessageID, m.ID)
	add(broker.HeaderCorrelationID, m.CorrelationID)
	add(broker.HeaderType, m.Type)
	add(broker.HeaderContentType, ct)
	for _, k := range slices.Sorted(maps.Keys(m.Headers)) {
		add(k, m.Headers[k])
	}
	r := &kgo.Record{Topic: topic, Value: m.Body, Headers: hs, Timestamp: m.Time}
	if m.Key != "" {
		r.Key = []byte(m.Key)
	}
	return r
}

// fromRecord maps a Kafka record back to a Message.
func fromRecord(r *kgo.Record) broker.Message {
	m := broker.Message{
		Key:     string(r.Key),
		Body:    r.Value,
		Time:    r.Timestamp,
		Headers: make(map[string]string, len(r.Headers)),
	}
	for _, h := range r.Headers {
		v := string(h.Value)
		switch h.Key {
		case broker.HeaderMessageID:
			m.ID = v
		case broker.HeaderCorrelationID:
			m.CorrelationID = v
		case broker.HeaderType:
			m.Type = v
		case broker.HeaderContentType:
			m.ContentType = v
		default:
			m.Headers[h.Key] = v
		}
	}
	return m
}

// dltRecord copies r for the dead-letter topic: same key, value and headers,
// plus (or replacing) x-error.
func dltRecord(r *kgo.Record, suffix string, cause error) *kgo.Record {
	hs := make([]kgo.RecordHeader, 0, len(r.Headers)+1)
	for _, h := range r.Headers {
		if h.Key != broker.HeaderError {
			hs = append(hs, h)
		}
	}
	hs = append(hs, kgo.RecordHeader{Key: broker.HeaderError, Value: []byte(cause.Error())})
	return &kgo.Record{Topic: dltTopic(r.Topic, suffix), Key: r.Key, Value: r.Value, Headers: hs, Timestamp: r.Timestamp}
}

// slogAdapter routes franz-go client logs (warnings and errors) to slog.
type slogAdapter struct{ l *slog.Logger }

func (a slogAdapter) Level() kgo.LogLevel { return kgo.LogLevelWarn }

func (a slogAdapter) Log(level kgo.LogLevel, msg string, kv ...any) {
	lvl := slog.LevelWarn
	switch level {
	case kgo.LogLevelError:
		lvl = slog.LevelError
	case kgo.LogLevelInfo:
		lvl = slog.LevelInfo
	case kgo.LogLevelDebug:
		lvl = slog.LevelDebug
	}
	a.l.Log(context.Background(), lvl, msg, kv...)
}
