//go:build integration

package app

import (
	"context"
	"testing"
)

// The examples of the domain are all there, with the status they say.
func TestAccessExamples(t *testing.T) {
	w := people(t)
	if n := w.count(`SELECT count(*) FROM role_right`); n != 13 {
		t.Errorf("%d rows of the matrix", n)
	}
	if n := w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Published' AND published_at IS NULL`); n != 1 {
		t.Errorf("the published sheet: %d", n)
	}
	for table, want := range map[string]int64{"person": 4, "role": 3, "feature": 9, "role_grant": 6, "role_grant_topic": 1, "region": 2, "site": 3, "topic": 2,
		"sheet": 1, "sheet_version": 1, "sheet_version_field": 5, "sheet_version_condition": 2, "inspection": 3} {
		if n := w.count(`SELECT count(*) FROM ` + table); n != want {
			t.Errorf("%s: %d examples, wanted %d", table, n, want)
		}
	}
	if n := w.count(`SELECT count(*) FROM inspection WHERE name LIKE 'CONTOH-%' AND status = 'Not Started'`) + w.count(`SELECT count(*) FROM sheet WHERE status = 'active'`); n != 4 {
		t.Errorf("%d examples with what only the service writes", n)
	}
	// nobody has made them, and a second time there is nothing new
	for _, c := range components {
		if err := c.seed(context.Background(), w.d, true); err != nil {
			t.Fatal(err)
		}
	}
	if n := w.count(`SELECT (SELECT count(*) FROM role_right) + (SELECT count(*) FROM role_grant_topic) + (SELECT count(*) FROM inspection) + (SELECT count(*) FROM inspection_history) + (SELECT count(*) FROM audit_entry)`); n != 13+1+3 {
		t.Errorf("%d rows after seeding twice", n)
	}
}
