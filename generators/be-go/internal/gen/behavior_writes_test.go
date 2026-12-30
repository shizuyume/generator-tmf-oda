package gen_test

import (
	"maps"
	"slices"
	"testing"
)

// What every action may change, as the test of every action holds it to (02-daftar-kemampuan.md, T10).
func TestWrites(t *testing.T) {
	c, err := parts(t, nil)
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]struct {
		changes map[string][]string
		makes   []string
	}{
		// the rows of a list that are added are no attributes of the record
		"hold": {changes: map[string][]string{"partOrder": {"note", "partOrderItem", "state"}}},
		// what is filled in goes to the rows of the new booking: no booking that is there changes
		"book":    {changes: map[string][]string{"shelf": {"lastUpdate", "level"}}, makes: []string{"booking"}},
		"release": {changes: map[string][]string{"booking": {"bookingItem", "bookingState", "validFor"}, "shelf": {"lastUpdate", "level"}}},
		// what another record is changed into, and what the action makes beside its own
		"cancel":   {changes: map[string][]string{"partOrder": {"cancelReason", "cancelledAt", "partOrderItem", "state"}}, makes: []string{"cancelPartOrder"}},
		"withdraw": {changes: map[string][]string{"partBill": {"appliedPayment", "lastUpdate", "left", "state"}}, makes: []string{"partBill"}},
		"issue":    {changes: map[string][]string{}, makes: []string{"partBill", "partBillItem"}},
	} {
		changes, makes := c.Writes(doing(t, c, name))
		if !maps.EqualFunc(changes, want.changes, slices.Equal) || !slices.Equal(makes, want.makes) {
			t.Errorf("%s: changes %v and makes %v, want %v and %v", name, changes, makes, want.changes, want.makes)
		}
	}
	if _, column, status := c.StatusOf(doing(t, c, "hold")); column != "state" || status != "state" {
		t.Errorf("the status of hold is at %q, %q", column, status)
	}
	// the record a refused action leaves for a client that expects one
	for name, want := range map[string][2]string{"book": {"refused", "bookingState"}, "cancel": {"refused", "state"}, "issue": {}, "hold": {}} {
		if to, at := c.FailedAs(doing(t, c, name)); to != want[0] || at != want[1] {
			t.Errorf("%s fails as %q at %q, want %v", name, to, at, want)
		}
	}
	if table, _, _ := c.StatusOf(doing(t, c, "issue")); table != "" {
		t.Errorf("an action that makes its record begins from no status, and has %q", table)
	}
}
