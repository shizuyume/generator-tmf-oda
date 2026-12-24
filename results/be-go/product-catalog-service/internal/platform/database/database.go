// Package database opens the PostgreSQL connection pool and holds the
// transaction and error helpers every repository uses. There is no global DB:
// the *gorm.DB is passed explicitly.
package database

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// Config is the pool configuration.
type Config struct {
	URL              string
	MaxOpen, MaxIdle int
	ConnMaxLifetime  time.Duration
	StatementTimeout time.Duration // server-side limit for every statement (0 = none)
	SlowThreshold    time.Duration
	Logger           *slog.Logger
}

// Open connects and verifies the connection.
func Open(ctx context.Context, cfg Config) (*gorm.DB, error) {
	dsn, err := withStatementTimeout(cfg.URL, cfg.StatementTimeout)
	if err != nil {
		return nil, err
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		Logger:                 slogLogger{log: cfg.Logger, slow: cfg.SlowThreshold},
		SkipDefaultTransaction: true, // transactions are explicit (WithTx)
		CreateBatchSize:        500,  // one INSERT takes 65535 values at most
	})
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		return nil, err
	}
	sqlDB.SetMaxOpenConns(cfg.MaxOpen)
	sqlDB.SetMaxIdleConns(cfg.MaxIdle)
	sqlDB.SetConnMaxLifetime(cfg.ConnMaxLifetime)
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := sqlDB.PingContext(pingCtx); err != nil {
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return db, nil
}

// withStatementTimeout adds statement_timeout as a runtime parameter; pgx sends
// unknown DSN parameters to the server as session settings.
func withStatementTimeout(dsn string, d time.Duration) (string, error) {
	if d <= 0 {
		return dsn, nil
	}
	u, err := url.Parse(dsn)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		return "", errors.New("DATABASE_URL must be a postgres:// URL")
	}
	q := u.Query()
	if q.Get("statement_timeout") == "" {
		q.Set("statement_timeout", strconv.FormatInt(d.Milliseconds(), 10))
	}
	u.RawQuery = q.Encode()
	return u.String(), nil
}

// WithTx runs fn in one transaction; any error rolls it back.
func WithTx(ctx context.Context, db *gorm.DB, fn func(tx *gorm.DB) error) error {
	return db.WithContext(ctx).Transaction(fn)
}

// Ping checks the connection (readiness probe).
func Ping(ctx context.Context, db *gorm.DB) error {
	sqlDB, err := db.DB()
	if err != nil {
		return err
	}
	return sqlDB.PingContext(ctx)
}

// IsUniqueViolation reports a duplicate key.
func IsUniqueViolation(err error) bool {
	return errors.Is(err, gorm.ErrDuplicatedKey) || pgCode(err) == "23505"
}

// IsForeignKeyViolation reports a broken reference.
func IsForeignKeyViolation(err error) bool {
	return errors.Is(err, gorm.ErrForeignKeyViolated) || pgCode(err) == "23503"
}

func pgCode(err error) string {
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		return pe.Code
	}
	return ""
}

// Exists reports whether a live (not soft-deleted) row with id exists in table.
// table comes from generated code, never from input.
func Exists(tx *gorm.DB, table, id string, softDelete bool) (bool, error) {
	q := tx.Table(table).Where("id = ?", id)
	if softDelete {
		q = q.Where("deleted_at IS NULL")
	}
	var n int64
	err := q.Limit(1).Count(&n).Error
	return n > 0, err
}

// slogLogger sends GORM's slow-query and error logs to slog. SQL text is logged,
// bind values are not (they may hold personal data).
type slogLogger struct {
	log  *slog.Logger
	slow time.Duration
}

func (l slogLogger) LogMode(logger.LogLevel) logger.Interface { return l }
func (l slogLogger) Info(ctx context.Context, msg string, a ...any) {
	l.logger().DebugContext(ctx, fmt.Sprintf(msg, a...))
}
func (l slogLogger) Warn(ctx context.Context, msg string, a ...any) {
	l.logger().WarnContext(ctx, fmt.Sprintf(msg, a...))
}
func (l slogLogger) Error(ctx context.Context, msg string, a ...any) {
	l.logger().ErrorContext(ctx, fmt.Sprintf(msg, a...))
}

func (l slogLogger) Trace(ctx context.Context, begin time.Time, fc func() (string, int64), err error) {
	elapsed := time.Since(begin)
	switch {
	case err != nil && !errors.Is(err, gorm.ErrRecordNotFound):
		sql, rows := fc()
		l.logger().DebugContext(ctx, "query failed", "error", err, "sql", sql, "rows", rows, "elapsed", elapsed)
	case l.slow > 0 && elapsed > l.slow:
		sql, rows := fc()
		l.logger().WarnContext(ctx, "slow query", "sql", sql, "rows", rows, "elapsed", elapsed)
	}
}

func (l slogLogger) logger() *slog.Logger {
	if l.log == nil {
		return slog.Default()
	}
	return l.log
}
