// Package broker defines the provider-neutral messaging contract used by the
// service (outbox relay, event consumers) and implemented by the rabbitmq and
// kafka subpackages.
//
// # Delivery semantics
//
// Delivery is at-least-once. A Publisher returns nil only after the broker has
// durably accepted the message (publisher confirm / acks=all); callers such as
// an outbox relay must retry on error, which can produce duplicates. A Consumer
// acknowledges (or commits) a message only after its Handler returned, so a
// crash or redelivery can hand the same message to a Handler more than once.
// Handlers must therefore be idempotent, keyed on Message.ID (header
// "message-id"), e.g. via a processed-messages table written in the same
// transaction as the side effect.
//
// A Handler error is retried a bounded number of times; an error wrapping
// ErrPermanent (or retries exhausted) moves the message to a dead-letter
// destination (RabbitMQ DLQ / Kafka DLT) instead.
package broker

import (
	"context"
	"errors"
	"time"
)

// Header names carried on the wire by every adapter. Trace context
// (traceparent, tracestate) is passed through untouched via Message.Headers.
const (
	HeaderMessageID     = "message-id"
	HeaderCorrelationID = "correlation-id"
	HeaderType          = "type"
	HeaderKey           = "message-key"
	HeaderContentType   = "content-type"
	HeaderSchemaVersion = "schema-version"
	HeaderTraceparent   = "traceparent"
	HeaderError         = "x-error"
	HeaderRetryCount    = "x-retry-count"
)

// DefaultContentType is used when Message.ContentType is empty.
const DefaultContentType = "application/json"

// Message is a broker-neutral event envelope.
type Message struct {
	ID            string // unique; consumers deduplicate on it
	Type          string // event type, e.g. "ProductOrderCreateEvent"
	Key           string // partition/ordering key (Kafka); informational on RabbitMQ
	CorrelationID string
	ContentType   string
	Headers       map[string]string
	Body          []byte
	Time          time.Time
}

// Publisher sends messages to a topic (Kafka topic / RabbitMQ exchange).
type Publisher interface {
	Publish(ctx context.Context, topic string, m Message) error
	Close() error
}

// Handler processes one message. Returning an error that wraps ErrPermanent
// skips retries and dead-letters the message.
type Handler func(ctx context.Context, m Message) error

// Consumer delivers messages to a Handler. Run blocks until ctx is done (it
// then waits for in-flight handlers and returns nil) or a fatal error occurs.
type Consumer interface {
	Run(ctx context.Context, h Handler) error
	Close() error
}

// ErrRejected marks a message the broker itself refuses, so sending it again is
// unlikely to help. Any other publish error means the broker could not be reached
// or did not answer.
var ErrRejected = errors.New("broker: message rejected")

// ErrPermanent marks a handler error as non-retryable (e.g. malformed payload).
var ErrPermanent = errors.New("broker: permanent failure")

// Noop is a Publisher that drops every message (provider "none").
type Noop struct{}

// Publish implements Publisher and discards m.
func (Noop) Publish(context.Context, string, Message) error { return nil }

// Close implements Publisher.
func (Noop) Close() error { return nil }

// Retryable reports whether a handler error should be retried, given how many
// retries already happened and the configured maximum.
func Retryable(err error, retries, maxRetries int) bool {
	return err != nil && !errors.Is(err, ErrPermanent) && retries < maxRetries
}
