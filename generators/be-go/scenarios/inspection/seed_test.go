//go:build integration

package app

import "testing"

// The examples of the domain are all there, with the status they say.
func TestAccessExamples(t *testing.T) {
	w := people(t)
	if n := w.count(`SELECT count(*) FROM role_right`); n != 13 {
		t.Errorf("%d rows of the matrix", n)
	}
	if n := w.count(`SELECT count(*) FROM sheet_version WHERE status = 'Published' AND published_at IS NULL`); n != 1 {
		t.Errorf("the published sheet: %d", n)
	}
}
