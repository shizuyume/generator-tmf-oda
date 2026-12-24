// Package migrate applies the versioned SQL migrations embedded in the binary.
// Each directory (platform, then one per API) has its own history table, so
// components can be added to a service without renumbering.
package migrate

import (
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"path"
	"strconv"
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

// All, as the number of steps of Down, rolls back everything.
const All = 0

// Down rolls back steps migrations of every directory (as many as it has), in
// reverse order.
func Down(databaseURL string, fsys fs.FS, dirs []string, steps int) error {
	for i := len(dirs) - 1; i >= 0; i-- {
		m, err := open(databaseURL, fsys, dirs[i])
		if err != nil {
			return err
		}
		if steps == All {
			err = m.Down()
		} else {
			err = m.Steps(-steps)
		}
		closeAll(m)
		var short gomigrate.ErrShortLimit
		if err != nil && !errors.Is(err, gomigrate.ErrNoChange) && !errors.Is(err, fs.ErrNotExist) && !errors.As(err, &short) {
			return fmt.Errorf("migrate %s down: %w", dirs[i], err)
		}
	}
	return nil
}

// State is how far the migrations of a directory have come.
type State struct {
	Dir             string
	Version, Latest uint
	Dirty           bool // a migration stopped half way: repair by hand, then Force
}

// Status reads the state of every directory.
func Status(databaseURL string, fsys fs.FS, dirs []string) ([]State, error) {
	var out []State
	for _, dir := range dirs {
		s := State{Dir: dir}
		files, err := fs.Glob(fsys, dir+"/*.up.sql")
		if err != nil {
			return nil, err
		}
		for _, f := range files {
			n, _, _ := strings.Cut(path.Base(f), "_")
			if v, err := strconv.ParseUint(n, 10, 32); err == nil {
				s.Latest = max(s.Latest, uint(v))
			}
		}
		m, err := open(databaseURL, fsys, dir)
		if err != nil {
			return nil, err
		}
		s.Version, s.Dirty, err = m.Version()
		closeAll(m)
		if err != nil && !errors.Is(err, gomigrate.ErrNilVersion) {
			return nil, fmt.Errorf("migrate %s status: %w", dir, err)
		}
		out = append(out, s)
	}
	return out, nil
}

// Force says that a directory is at version, without running anything.
func Force(databaseURL string, fsys fs.FS, dir string, version int) error {
	m, err := open(databaseURL, fsys, dir)
	if err != nil {
		return err
	}
	defer closeAll(m)
	if err := m.Force(version); err != nil {
		return fmt.Errorf("migrate %s force: %w", dir, err)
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
