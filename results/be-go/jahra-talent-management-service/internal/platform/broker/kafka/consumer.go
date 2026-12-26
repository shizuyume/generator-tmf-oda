package kafka

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"

	"example.com/tmf/jahra-talent-management-service/internal/platform/broker"
)

const commitTimeout = 10 * time.Second

// Consumer is a consumer-group member with manual offset commits, in-place
// retries and a dead-letter topic.
type Consumer struct {
	cfg ConsumerConfig
	log *slog.Logger
	cl  *kgo.Client

	// produceDLT writes a dead-letter record; replaced in tests.
	produceDLT func(ctx context.Context, r *kgo.Record) error

	closeOnce sync.Once
}

var _ broker.Consumer = (*Consumer)(nil)

// NewConsumer creates the group client (auto-commit off, rebalances blocked
// while a polled batch is processed).
func NewConsumer(cfg ConsumerConfig) (*Consumer, error) {
	if err := cfg.setDefaults(); err != nil {
		return nil, err
	}
	log := cfg.Logger.With("component", "kafka.consumer", "group", cfg.Group)
	cl, err := kgo.NewClient(
		kgo.SeedBrokers(cfg.Brokers...),
		kgo.ConsumerGroup(cfg.Group),
		kgo.ConsumeTopics(cfg.Topics...),
		kgo.DisableAutoCommit(),
		kgo.BlockRebalanceOnPoll(),
		kgo.RequiredAcks(kgo.AllISRAcks()), // for DLT produces
		kgo.WithLogger(slogAdapter{log}),
	)
	if err != nil {
		return nil, fmt.Errorf("kafka: new client: %w", err)
	}
	c := &Consumer{cfg: cfg, log: log, cl: cl}
	c.produceDLT = func(ctx context.Context, r *kgo.Record) error {
		return c.cl.ProduceSync(ctx, r).FirstErr()
	}
	return c, nil
}

// Run polls until ctx is cancelled (returns nil; an unfinished batch is not
// committed and will be redelivered) or a dead-letter produce / commit fails
// (returns the error; uncommitted records are redelivered after restart).
// After an error, Close the Consumer and create a new one rather than calling
// Run again: the client still tracks the unhandled records as polled.
func (c *Consumer) Run(ctx context.Context, h broker.Handler) error {
	for {
		fetches := c.cl.PollFetches(ctx)
		if fetches.IsClientClosed() || ctx.Err() != nil {
			c.cl.AllowRebalance()
			return nil
		}
		fetches.EachError(func(topic string, p int32, err error) {
			c.log.Warn("fetch error", "topic", topic, "partition", p, "error", err)
		})
		var err error
		fetches.EachRecord(func(r *kgo.Record) {
			if err == nil {
				err = c.handle(ctx, h, r)
			}
		})
		if err == nil {
			// Commit even if ctx was just cancelled: the batch is done.
			cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), commitTimeout)
			err = c.cl.CommitUncommittedOffsets(cctx)
			cancel()
			if err != nil {
				err = fmt.Errorf("kafka: commit offsets: %w", err)
			}
		}
		c.cl.AllowRebalance()
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			return err
		}
	}
}

// handle runs h on one record, retrying in place, and dead-letters it when
// retries are exhausted or the error is permanent. A non-nil return means the
// record was neither handled nor dead-lettered (stop, do not commit).
func (c *Consumer) handle(ctx context.Context, h broker.Handler, r *kgo.Record) error {
	m := fromRecord(r)
	log := c.log.With("topic", r.Topic, "partition", r.Partition, "offset", r.Offset, "message_id", m.ID)
	hctx := context.WithoutCancel(ctx) // let an in-flight handler finish on shutdown
	for attempt := 0; ; attempt++ {
		err := safeHandle(hctx, h, m)
		if err == nil {
			return nil
		}
		if !broker.Retryable(err, attempt, c.cfg.MaxRetries) {
			log.Error("dead-lettering record", "error", err, "retries", attempt)
			if perr := c.produceDLT(hctx, dltRecord(r, c.cfg.DLTSuffix, err)); perr != nil {
				return fmt.Errorf("kafka: produce to dead-letter topic: %w", perr)
			}
			return nil
		}
		log.Warn("handler failed, retrying", "error", err, "retry", attempt+1)
		t := time.NewTimer(c.cfg.RetryBackoff)
		select {
		case <-ctx.Done():
			t.Stop()
			return ctx.Err()
		case <-t.C:
		}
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

// Close leaves the group and closes the client. Call it after Run returned.
func (c *Consumer) Close() error {
	c.closeOnce.Do(c.cl.CloseAllowingRebalance)
	return nil
}
