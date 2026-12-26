// Package rabbitmq implements broker.Publisher and broker.Consumer on RabbitMQ
// (AMQP 0-9-1, github.com/rabbitmq/amqp091-go).
//
// Topology: a broker topic is a durable "topic" exchange; the routing key is
// Message.Type. Each consumer owns a durable queue bound to that exchange
// with x-dead-letter-exchange "<queue>.dlx" (fanout) bound to "<queue>.dlq".
//
// Delivery is at-least-once (see package broker): publishes wait for a
// publisher confirm, consumers ack manually after the handler returns, and a
// failed message is republished to its own queue (default exchange) with
// x-retry-count+1 before the original is acked. Handlers must be idempotent on
// Message.ID. Messages published to an exchange with no bound queue are
// dropped by RabbitMQ (mandatory=false); declare consumer queues first.
package rabbitmq

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

const dialTimeout = 10 * time.Second

// ErrNotConnected is returned by Publish while the connection is being
// re-established; callers (the outbox relay) retry later.
var ErrNotConnected = errors.New("rabbitmq: not connected")

// Config configures a Publisher.
type Config struct {
	URL            string        // amqp://user:pass@host:5672/vhost
	ConfirmTimeout time.Duration // default 5s
	ReconnectDelay time.Duration // default 2s
	Logger         *slog.Logger  // default slog.Default()
}

func (c *Config) setDefaults() error {
	if c.URL == "" {
		return errors.New("rabbitmq: URL is required")
	}
	if c.ConfirmTimeout <= 0 {
		c.ConfirmTimeout = 5 * time.Second
	}
	if c.ReconnectDelay <= 0 {
		c.ReconnectDelay = 2 * time.Second
	}
	if c.Logger == nil {
		c.Logger = slog.Default()
	}
	return nil
}

// ConsumerConfig configures a Consumer.
type ConsumerConfig struct {
	URL         string
	Exchange    string   // topic exchange to bind to (declared if missing)
	Queue       string   // durable queue owned by this service
	BindingKeys []string // routing keys (event types); default ["#"]
	Prefetch    int      // unacked deliveries and concurrent handlers; default 10
	MaxRetries  int      // retries before dead-lettering; 0 = dead-letter on first error
	RetryDelay  time.Duration
	Logger      *slog.Logger
}

func (c *ConsumerConfig) setDefaults() error {
	switch {
	case c.URL == "":
		return errors.New("rabbitmq: URL is required")
	case c.Exchange == "":
		return errors.New("rabbitmq: Exchange is required")
	case c.Queue == "":
		return errors.New("rabbitmq: Queue is required")
	case c.MaxRetries < 0:
		return errors.New("rabbitmq: MaxRetries must be >= 0")
	case c.Prefetch < 0:
		return errors.New("rabbitmq: Prefetch must be >= 0")
	}
	if len(c.BindingKeys) == 0 {
		c.BindingKeys = []string{"#"}
	}
	if c.Prefetch == 0 {
		c.Prefetch = 10
	}
	if c.RetryDelay <= 0 {
		c.RetryDelay = time.Second
	}
	if c.Logger == nil {
		c.Logger = slog.Default()
	}
	return nil
}

func dlxName(queue string) string { return queue + ".dlx" }
func dlqName(queue string) string { return queue + ".dlq" }

func dial(url string) (*amqp.Connection, error) {
	conn, err := amqp.DialConfig(url, amqp.Config{Dial: amqp.DefaultDial(dialTimeout)})
	if err != nil {
		return nil, fmt.Errorf("rabbitmq: dial: %w", err)
	}
	return conn, nil
}

// toPublishing maps a Message to an AMQP publishing (persistent).
func toPublishing(m broker.Message) amqp.Publishing {
	h := make(amqp.Table, len(m.Headers)+1)
	for k, v := range m.Headers {
		h[k] = v
	}
	if m.Key != "" {
		h[broker.HeaderKey] = m.Key
	}
	ct := m.ContentType
	if ct == "" {
		ct = broker.DefaultContentType
	}
	return amqp.Publishing{
		Headers:       h,
		ContentType:   ct,
		DeliveryMode:  amqp.Persistent,
		CorrelationId: m.CorrelationID,
		MessageId:     m.ID,
		Timestamp:     m.Time,
		Type:          m.Type,
		Body:          m.Body,
	}
}

// fromDelivery maps an AMQP delivery back to a Message. Scalar headers are
// stringified; structured ones (x-death) and the internal retry/key headers
// are dropped from Headers.
func fromDelivery(d amqp.Delivery) broker.Message {
	m := broker.Message{
		ID:            d.MessageId,
		Type:          d.Type,
		CorrelationID: d.CorrelationId,
		ContentType:   d.ContentType,
		Body:          d.Body,
		Time:          d.Timestamp,
		Headers:       make(map[string]string, len(d.Headers)),
	}
	if m.Type == "" {
		m.Type = d.RoutingKey
	}
	for k, v := range d.Headers {
		switch k {
		case broker.HeaderKey:
			m.Key, _ = v.(string)
			continue
		case broker.HeaderRetryCount:
			continue
		}
		switch x := v.(type) {
		case string:
			m.Headers[k] = x
		case bool, int, int8, int16, int32, int64, uint8, uint16, uint32, uint64, float32, float64:
			m.Headers[k] = fmt.Sprint(x)
		}
	}
	return m
}

// retryCount reads x-retry-count from AMQP headers (any integer type or a
// decimal string); missing or malformed means 0.
func retryCount(h amqp.Table) int {
	switch v := h[broker.HeaderRetryCount].(type) {
	case int:
		return v
	case int16:
		return int(v)
	case int32:
		return int(v)
	case int64:
		return int(v)
	case string:
		n, _ := strconv.Atoi(v)
		return n
	}
	return 0
}

// retryPublishing copies a delivery for republishing with x-retry-count+1.
func retryPublishing(d amqp.Delivery, errMsg string) amqp.Publishing {
	h := make(amqp.Table, len(d.Headers)+2)
	for k, v := range d.Headers {
		h[k] = v
	}
	h[broker.HeaderRetryCount] = int32(retryCount(d.Headers) + 1)
	h[broker.HeaderError] = errMsg
	typ := d.Type
	if typ == "" {
		typ = d.RoutingKey
	}
	return amqp.Publishing{
		Headers:         h,
		ContentType:     d.ContentType,
		ContentEncoding: d.ContentEncoding,
		DeliveryMode:    amqp.Persistent,
		Priority:        d.Priority,
		CorrelationId:   d.CorrelationId,
		MessageId:       d.MessageId,
		Timestamp:       d.Timestamp,
		Type:            typ,
		AppId:           d.AppId,
		Body:            d.Body,
	}
}

// waitConfirm waits for a publisher confirm, bounded by timeout.
func waitConfirm(ctx context.Context, dc *amqp.DeferredConfirmation, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	ok, err := dc.WaitContext(ctx)
	if err != nil {
		return fmt.Errorf("rabbitmq: waiting for confirm: %w", err)
	}
	if !ok {
		return fmt.Errorf("rabbitmq: message nacked: %w", broker.ErrRejected)
	}
	return nil
}
