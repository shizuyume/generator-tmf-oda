// Package migrate applies the versioned SQL migrations embedded in the binary.
// Each directory (platform, then one per API) has its own history table, so
// components can be added to a service without renumbering.
package migrate

import (
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"strings"

	gomigrate "github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"
)

// Up applies all pending migrations of every directory, in order.
func Up(databaseURL string, fsys fs.FS, dirs []string) error {
	for _, dir := range dirs {
		m, err := open(databaseURL, fsys, dir)
		if err != nil {
			return err
		}
		err = m.Up()
		closeAll(m)
		if err != nil && !errors.Is(err, gomigrate.ErrNoChange) {
			return fmt.Errorf("migrate %s up: %w", dir, err)
		}
	}
	return nil
}

// Down rolls back steps migrations of every directory, in reverse order. steps
// <= 0 rolls back everything.
func Down(databaseURL string, fsys fs.FS, dirs []string, steps int) error {
	for i := len(dirs) - 1; i >= 0; i-- {
		m, err := open(databaseURL, fsys, dirs[i])
		if err != nil {
			return err
		}
		if steps > 0 {
			err = m.Steps(-steps)
		} else {
			err = m.Down()
		}
		closeAll(m)
		if err != nil && !errors.Is(err, gomigrate.ErrNoChange) && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("migrate %s down: %w", dirs[i], err)
		}
	}
	return nil
}

func open(databaseURL string, fsys fs.FS, dir string) (*gomigrate.Migrate, error) {
	src, err := iofs.New(fsys, dir)
	if err != nil {
		return nil, fmt.Errorf("migrations %s: %w", dir, err)
	}
	dbURL, err := pgx5URL(databaseURL, "schema_migrations_"+strings.ReplaceAll(dir, "/", "_"))
	if err != nil {
		return nil, err
	}
	m, err := gomigrate.NewWithSourceInstance("iofs", src, dbURL)
	if err != nil {
		return nil, fmt.Errorf("migrations %s: %w", dir, err)
	}
	return m, nil
}

// pgx5URL rewrites postgres:// to the pgx5:// scheme golang-migrate registers and
// sets the history table.
func pgx5URL(databaseURL, table string) (string, error) {
	u, err := url.Parse(databaseURL)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		return "", errors.New("DATABASE_URL must be a postgres:// URL")
	}
	u.Scheme = "pgx5"
	q := u.Query()
	q.Del("statement_timeout")
	q.Set("x-migrations-table", table)
	u.RawQuery = q.Encode()
	return u.String(), nil
}

func closeAll(m *gomigrate.Migrate) { _, _ = m.Close() }
