package rabbitmq

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
	amqp "github.com/rabbitmq/amqp091-go"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

// Consumer consumes one queue with manual acks, bounded concurrency
// (Prefetch), delayed retries and a dead-letter queue. It does not reconnect:
// Run returns an error when the connection drops and the caller (process
// supervisor) restarts it; unacked messages are redelivered by RabbitMQ.
type Consumer struct {
	cfg   ConsumerConfig
	log   *slog.Logger
	conn  *amqp.Connection
	ch    *amqp.Channel // consume channel
	pubCh *amqp.Channel // confirm channel for retry republishes
	tag   string

	// retry republishes p to the consumer's queue; replaced in tests.
	retry func(ctx context.Context, p amqp.Publishing) error

	closeOnce sync.Once
}

var _ broker.Consumer = (*Consumer)(nil)

// NewConsumer connects and declares the exchange, queue, bindings and DLX/DLQ.
func NewConsumer(cfg ConsumerConfig) (*Consumer, error) {
	if err := cfg.setDefaults(); err != nil {
		return nil, err
	}
	conn, err := dial(cfg.URL)
	if err != nil {
		return nil, err
	}
	c := &Consumer{
		cfg:  cfg,
		log:  cfg.Logger.With("component", "rabbitmq.consumer", "queue", cfg.Queue),
		conn: conn,
		tag:  cfg.Queue + "-" + uuid.NewString(),
	}
	c.retry = c.republish
	if err := c.setup(); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return c, nil
}

func (c *Consumer) setup() error {
	var err error
	if c.ch, err = c.conn.Channel(); err != nil {
		return fmt.Errorf("rabbitmq: open channel: %w", err)
	}
	if err = c.ch.Qos(c.cfg.Prefetch, 0, false); err != nil {
		return fmt.Errorf("rabbitmq: qos: %w", err)
	}
	if c.pubCh, err = c.conn.Channel(); err != nil {
		return fmt.Errorf("rabbitmq: open retry channel: %w", err)
	}
	if err = c.pubCh.Confirm(false); err != nil {
		return fmt.Errorf("rabbitmq: confirm mode: %w", err)
	}
	q, dlx, dlq := c.cfg.Queue, dlxName(c.cfg.Queue), dlqName(c.cfg.Queue)
	steps := []struct {
		what string
		fn   func() error
	}{
		{"exchange " + c.cfg.Exchange, func() error {
			return c.ch.ExchangeDeclare(c.cfg.Exchange, amqp.ExchangeTopic, true, false, false, false, nil)
		}},
		{"dlx " + dlx, func() error {
			return c.ch.ExchangeDeclare(dlx, amqp.ExchangeFanout, true, false, false, false, nil)
		}},
		{"dlq " + dlq, func() error {
			_, err := c.ch.QueueDeclare(dlq, true, false, false, false, nil)
			return err
		}},
		{"dlq binding", func() error { return c.ch.QueueBind(dlq, "", dlx, false, nil) }},
		{"queue " + q, func() error {
			_, err := c.ch.QueueDeclare(q, true, false, false, false, amqp.Table{"x-dead-letter-exchange": dlx})
			return err
		}},
	}
	for _, s := range steps {
		if err := s.fn(); err != nil {
			return fmt.Errorf("rabbitmq: declare %s: %w", s.what, err)
		}
	}
	for _, key := range c.cfg.BindingKeys {
		if err := c.ch.QueueBind(q, key, c.cfg.Exchange, false, nil); err != nil {
			return fmt.Errorf("rabbitmq: bind %q to %q: %w", key, c.cfg.Exchange, err)
		}
	}
	return nil
}

// Run consumes until ctx is cancelled (returns nil after in-flight handlers
// finish; prefetched but unstarted messages are requeued by the broker) or
// the delivery channel closes (returns an error).
func (c *Consumer) Run(ctx context.Context, h broker.Handler) error {
	deliveries, err := c.ch.Consume(c.cfg.Queue, c.tag, false, false, false, false, nil)
	if err != nil {
		return fmt.Errorf("rabbitmq: consume %q: %w", c.cfg.Queue, err)
	}
	sem := make(chan struct{}, c.cfg.Prefetch)
	var wg sync.WaitGroup
	defer wg.Wait()
	for {
		select {
		case <-ctx.Done():
			if err := c.ch.Cancel(c.tag, false); err != nil {
				c.log.Warn("cancel consumer", "error", err)
			}
			return nil
		case d, ok := <-deliveries:
			if !ok {
				return errors.New("rabbitmq: delivery channel closed")
			}
			sem <- struct{}{}
			wg.Add(1)
			go func() {
				defer func() { <-sem; wg.Done() }()
				c.process(ctx, h, d)
			}()
		}
	}
}

// process runs the handler and settles the delivery. The handler gets a
// context that is not cancelled on shutdown so in-flight work can finish.
func (c *Consumer) process(ctx context.Context, h broker.Handler, d amqp.Delivery) {
	m := fromDelivery(d)
	log := c.log.With("message_id", m.ID, "type", m.Type)
	err := safeHandle(context.WithoutCancel(ctx), h, m)
	if err == nil {
		c.settle(log, d.Ack(false))
		return
	}
	retries := retryCount(d.Headers)
	if !broker.Retryable(err, retries, c.cfg.MaxRetries) {
		log.Error("dead-lettering message", "error", err, "retries", retries)
		c.settle(log, d.Nack(false, false))
		return
	}
	log.Warn("handler failed, scheduling retry", "error", err, "retry", retries+1)
	t := time.NewTimer(c.cfg.RetryDelay)
	select {
	case <-ctx.Done(): // shutting down: give it back to the queue unchanged
		t.Stop()
		c.settle(log, d.Nack(false, true))
		return
	case <-t.C:
	}
	if rerr := c.retry(context.WithoutCancel(ctx), retryPublishing(d, err.Error())); rerr != nil {
		log.Error("retry republish failed, requeueing", "error", rerr)
		c.settle(log, d.Nack(false, true))
		return
	}
	c.settle(log, d.Ack(false))
}

func (c *Consumer) settle(log *slog.Logger, err error) {
	if err != nil {
		log.Error("ack/nack failed", "error", err)
	}
}

func safeHandle(ctx context.Context, h broker.Handler, m broker.Message) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("handler panic: %v", r)
		}
	}()
	return h(ctx, m)
}

func (c *Consumer) republish(ctx context.Context, p amqp.Publishing) error {
	dc, err := c.pubCh.PublishWithDeferredConfirmWithContext(ctx, "", c.cfg.Queue, false, false, p)
	if err != nil {
		return err
	}
	return waitConfirm(ctx, dc, 10*time.Second)
}

// Close closes the connection (and with it both channels). Idempotent.
func (c *Consumer) Close() error {
	var err error
	c.closeOnce.Do(func() {
		if !c.conn.IsClosed() {
			err = c.conn.Close()
		}
	})
	return err
}
