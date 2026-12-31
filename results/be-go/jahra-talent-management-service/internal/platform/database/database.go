// Package database opens the PostgreSQL connection pool and holds the
// transaction and error helpers every repository uses. There is no global DB:
// the *gorm.DB is passed explicitly.
package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

// Config is the pool configuration.
type Config struct {
	URL              string
	MaxOpen, MaxIdle int
	ConnMaxLifetime  time.Duration
	StatementTimeout time.Duration // server-side limit for every statement (0 = none)
	LockTimeout      time.Duration // how long a statement waits for a row somebody else holds (0 = no limit)
	SlowThreshold    time.Duration
	Logger           *slog.Logger
}

// Open connects and verifies the connection.
func Open(ctx context.Context, cfg Config) (*gorm.DB, error) {
	dsn, err := withTimeouts(cfg.URL, map[string]time.Duration{"statement_timeout": cfg.StatementTimeout, "lock_timeout": cfg.LockTimeout,
		// a transaction left open keeps rows locked and the database from cleaning up
		"idle_in_transaction_session_timeout": 30 * time.Second})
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

// withTimeouts adds PostgreSQL's limits as runtime parameters; pgx sends unknown
// DSN parameters to the server as session settings.
func withTimeouts(dsn string, limits map[string]time.Duration) (string, error) {
	u, err := url.Parse(dsn)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		return "", errors.New("DATABASE_URL must be a postgres:// URL")
	}
	q := u.Query()
	for name, d := range limits {
		if d > 0 && q.Get(name) == "" {
			q.Set(name, strconv.FormatInt(d.Milliseconds(), 10))
		}
	}
	u.RawQuery = q.Encode()
	return u.String(), nil
}

// WithTx runs fn in one transaction; any error rolls it back. When PostgreSQL
// ends the transaction for another one's sake (deadlock, serialization), it is run
// again, so fn must not keep anything from a run that failed.
func WithTx(ctx context.Context, db *gorm.DB, fn func(tx *gorm.DB) error) error {
	for try := 1; ; try++ {
		err := ended(ctx, db.WithContext(ctx).Transaction(fn))
		if code := pgCode(err); try == 3 || (code != "40001" && code != "40P01") {
			return err
		}
		select {
		case <-ctx.Done():
			return err
		case <-time.After(time.Duration(try) * 20 * time.Millisecond):
		}
	}
}

// ReadTx runs the queries of fn on one state of the database: what others commit
// in between is not seen, so a record never comes back half changed.
func ReadTx(ctx context.Context, db *gorm.DB, fn func(tx *gorm.DB) error) error {
	return ended(ctx, db.WithContext(ctx).Transaction(fn, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true}))
}

// ended says why a transaction is over when that is because ctx is: database/sql rolls it back at that moment, and
// whatever comes next, the commit too, hears only that it is done.
func ended(ctx context.Context, err error) error {
	if ctx.Err() != nil && errors.Is(err, sql.ErrTxDone) {
		return fmt.Errorf("the transaction was rolled back: %w", ctx.Err())
	}
	return err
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

// ConstraintName is the constraint or unique index an error is about.
func ConstraintName(err error) string {
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		return pe.ConstraintName
	}
	return ""
}

func pgCode(err error) string {
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		return pe.Code
	}
	return ""
}

// Exists reports whether a live (not soft-deleted) row with id exists in table, and
// keeps it from being changed or deleted until the transaction ends. table comes
// from generated code, never from input.
func Exists(tx *gorm.DB, table, id string, softDelete bool) (bool, error) {
	q := tx.Table(table).Select("id").Where("id = ?", id).Clauses(clause.Locking{Strength: "SHARE"})
	if softDelete {
		q = q.Where("deleted_at IS NULL")
	}
	var found []string
	err := q.Limit(1).Find(&found).Error
	return len(found) > 0, err
}

// Replace puts items in the place of the rows that belong to owner by column.
func Replace[T any](tx *gorm.DB, column, owner string, items []T) error {
	if err := tx.Where(clause.Eq{Column: clause.Column{Name: column}, Value: owner}).Delete(new(T)).Error; err != nil {
		return err
	}
	if len(items) == 0 {
		return nil
	}
	return tx.Create(&items).Error
}

type allowMissing struct{}

// AllowMissing lets a record be created although it refers to others that are not
// there; such a reference is left out (seeding the examples of a spec).
func AllowMissing(ctx context.Context) context.Context {
	return context.WithValue(ctx, allowMissing{}, true)
}

// MissingAllowed reports whether AllowMissing was asked for.
func MissingAllowed(ctx context.Context) bool { return ctx.Value(allowMissing{}) != nil }

// slogLogger sends GORM's slow-query and error logs to slog. SQL text is logged,
// bind values are not (they may hold personal data).
type slogLogger struct {
	log  *slog.Logger
	slow time.Duration
}

// ParamsFilter is how GORM asks for a statement without its values.
func (slogLogger) ParamsFilter(_ context.Context, sql string, _ ...any) (string, []any) {
	return sql, nil
}

func init() { logger.RecorderParamsFilter = slogLogger{}.ParamsFilter } // Scan does not ask the logger itself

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
