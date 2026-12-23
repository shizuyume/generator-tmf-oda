package rabbitmq

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
	amqp "github.com/rabbitmq/amqp091-go"

	"example.com/tmf/product-catalog-service/internal/platform/broker"
)

// Publisher publishes to topic exchanges with publisher confirms and
// reconnects in the background. It is safe for concurrent use.
type Publisher struct {
	cfg Config
	log *slog.Logger

	mu   sync.RWMutex // guards conn, ch
	conn *amqp.Connection
	ch   *amqp.Channel

	declMu   sync.Mutex // guards declared
	declared map[string]bool

	stop      chan struct{}
	done      chan struct{}
	closeOnce sync.Once
}

var _ broker.Publisher = (*Publisher)(nil)

// NewPublisher connects to RabbitMQ and starts the reconnect loop. It fails
// if the first connection cannot be established; ctx bounds that attempt.
func NewPublisher(ctx context.Context, cfg Config) (*Publisher, error) {
	if err := cfg.setDefaults(); err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	p := &Publisher{
		cfg:      cfg,
		log:      cfg.Logger.With("component", "rabbitmq.publisher"),
		declared: map[string]bool{},
		stop:     make(chan struct{}),
		done:     make(chan struct{}),
	}
	connClosed, chClosed, err := p.connect()
	if err != nil {
		return nil, err
	}
	go p.supervise(connClosed, chClosed)
	return p, nil
}

func (p *Publisher) connect() (connClosed, chClosed chan *amqp.Error, err error) {
	conn, err := dial(p.cfg.URL)
	if err != nil {
		return nil, nil, err
	}
	ch, err := conn.Channel()
	if err == nil {
		err = ch.Confirm(false)
	}
	if err != nil {
		_ = conn.Close()
		return nil, nil, fmt.Errorf("rabbitmq: open confirm channel: %w", err)
	}
	connClosed = conn.NotifyClose(make(chan *amqp.Error, 1))
	chClosed = ch.NotifyClose(make(chan *amqp.Error, 1))

	p.declMu.Lock()
	p.declared = map[string]bool{}
	p.declMu.Unlock()
	p.mu.Lock()
	p.conn, p.ch = conn, ch
	p.mu.Unlock()
	return connClosed, chClosed, nil
}

func (p *Publisher) teardown() {
	p.mu.Lock()
	conn := p.conn
	p.conn, p.ch = nil, nil
	p.mu.Unlock()
	if conn != nil {
		_ = conn.Close()
	}
}

// supervise waits for the connection or channel to close and reconnects
// every ReconnectDelay until it succeeds or Close is called.
func (p *Publisher) supervise(connClosed, chClosed chan *amqp.Error) {
	defer close(p.done)
	for {
		var cause *amqp.Error
		select {
		case <-p.stop:
			return
		case cause = <-connClosed:
		case cause = <-chClosed:
		}
		p.log.Warn("connection lost, reconnecting", "error", cause)
		p.teardown()
		for {
			t := time.NewTimer(p.cfg.ReconnectDelay)
			select {
			case <-p.stop:
				t.Stop()
				return
			case <-t.C:
			}
			var err error
			if connClosed, chClosed, err = p.connect(); err == nil {
				p.log.Info("reconnected")
				break
			}
			p.log.Warn("reconnect failed", "error", err)
		}
	}
}

// Publish sends m to the topic exchange (declared on first use) with routing
// key m.Type and waits for the broker confirm. A missing m.ID is filled with
// a UUID. While disconnected it fails fast with ErrNotConnected.
func (p *Publisher) Publish(ctx context.Context, topic string, m broker.Message) error {
	p.mu.RLock()
	ch := p.ch
	p.mu.RUnlock()
	if ch == nil {
		return ErrNotConnected
	}
	if err := p.declare(ch, topic); err != nil {
		return err
	}
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	if m.Time.IsZero() {
		m.Time = time.Now().UTC()
	}
	dc, err := ch.PublishWithDeferredConfirmWithContext(ctx, topic, m.Type, false, false, toPublishing(m))
	if err != nil {
		return fmt.Errorf("rabbitmq: publish to %q: %w", topic, err)
	}
	return waitConfirm(ctx, dc, p.cfg.ConfirmTimeout)
}

func (p *Publisher) declare(ch *amqp.Channel, exchange string) error {
	p.declMu.Lock()
	defer p.declMu.Unlock()
	if p.declared[exchange] {
		return nil
	}
	if err := ch.ExchangeDeclare(exchange, amqp.ExchangeTopic, true, false, false, false, nil); err != nil {
		return fmt.Errorf("rabbitmq: declare exchange %q: %w", exchange, err)
	}
	p.declared[exchange] = true
	return nil
}

// Close stops the reconnect loop and closes the connection. It is idempotent.
func (p *Publisher) Close() error {
	p.closeOnce.Do(func() {
		close(p.stop)
		<-p.done
		p.teardown()
	})
	return nil
}
