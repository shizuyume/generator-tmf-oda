package migrate

import (
	"strings"
	"testing"
)

func TestPgx5URL(t *testing.T) {
	got, err := pgx5URL("postgres://u:p@h/db?sslmode=disable", "schema_migrations_tmf736")
	if err != nil || !strings.HasPrefix(got, "pgx5://") || !strings.Contains(got, "x-migrations-table=schema_migrations_tmf736") {
		t.Fatalf("%q %v", got, err)
	}
	if _, err := pgx5URL("http://x", "t"); err == nil {
		t.Fatal("bad scheme accepted")
	}
}
