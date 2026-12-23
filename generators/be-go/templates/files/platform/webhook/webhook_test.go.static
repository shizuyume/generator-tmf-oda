package webhook

import "testing"

func TestMatches(t *testing.T) {
	env := map[string]any{"eventType": "ThingCreateEvent", "event": map[string]any{"thing": map[string]any{"status": "active"}}}
	q := func(s string) *string { return &s }
	cases := []struct {
		query *string
		want  bool
	}{
		{nil, true},
		{q(""), true},
		{q("eventType=ThingCreateEvent"), true},
		{q("eventType=ThingDeleteEvent,ThingCreateEvent"), true},
		{q("eventType=ThingDeleteEvent"), false},
		{q("eventType=ThingCreateEvent&event.thing.status=active"), true},
		{q("eventType=ThingCreateEvent&event.thing.status=gone"), false},
		{q("$[?(@.eventType=='ThingCreateEvent')]"), true},
		{q("$[?(@.event.thing.status=='gone')]"), false},
	}
	for _, c := range cases {
		if got := Matches(c.query, env); got != c.want {
			t.Errorf("Matches(%v) = %v, want %v", *orEmpty(c.query), got, c.want)
		}
	}
	if err := ValidateQuery("$[?(@.x=="); err == nil {
		t.Error("broken JSONPath accepted")
	}
}

func orEmpty(s *string) *string {
	if s == nil {
		e := "<nil>"
		return &e
	}
	return s
}
