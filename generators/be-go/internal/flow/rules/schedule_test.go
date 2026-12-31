package rules

import (
	"encoding/json"
	"testing"
	"time"
)

func TestNextOfASchedule(t *testing.T) {
	jakarta := time.FixedZone("WIB", 7*3600)
	at := func(s string) time.Time {
		v, err := time.ParseInLocation("2006-01-02 15:04", s, jakarta)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	week := []any{"mon", "fri"}
	for _, c := range []struct {
		name       string
		s          Schedule
		from, want string
	}{
		{"later today", Schedule{Every: "day", At: "07:00"}, "2026-12-31 06:59", "2026-12-31 07:00"},
		{"at the moment itself it is the next one", Schedule{Every: "day", At: "07:00"}, "2026-12-31 07:00", "2027-01-01 07:00"},
		{"the next of several days", Schedule{Every: "week", On: week, At: "08:30"}, "2026-12-29 10:00", "2027-01-01 08:30"},
		{"the week after", Schedule{Every: "week", On: []any{"thu"}, At: "08:30"}, "2026-12-31 08:30", "2027-01-07 08:30"},
		{"a day of the month", Schedule{Every: "month", On: []any{1, 15}, At: "00:00"}, "2027-01-02 00:00", "2027-01-15 00:00"},
		{"a month without that day has its last one", Schedule{Every: "month", On: []any{31}, At: "23:59"}, "2027-01-31 23:59", "2027-02-28 23:59"},
		{"and only once", Schedule{Every: "month", On: []any{29, 30, 31}, At: "23:59"}, "2027-02-28 23:59", "2027-03-29 23:59"},
		{"a leap year", Schedule{Every: "month", On: []any{29}, At: "05:00"}, "2028-02-01 00:00", "2028-02-29 05:00"},
	} {
		data, err := json.Marshal(c.s) // as it is in a flow
		if err != nil {
			t.Fatal(err)
		}
		c.s = Schedule{}
		if err := decode(data, &c.s); err != nil {
			t.Fatal(err)
		}
		if got := c.s.Next(at(c.from), jakarta); !got.Equal(at(c.want)) {
			t.Errorf("%s: %s, not %s", c.name, got, c.want)
		}
	}
	if got := (&Schedule{Every: "week", At: "07:00"}).Next(at("2026-12-31 07:00"), jakarta); !got.IsZero() {
		t.Errorf("no days at all: %s", got)
	}
	// the clock is that of the application, whatever that of the computer says
	utc := time.Date(2026, 12, 31, 23, 30, 0, 0, time.UTC) // 06:30 in Jakarta, a day later
	if got := (&Schedule{Every: "day", At: "07:00"}).Next(utc, jakarta); !got.Equal(at("2027-01-01 07:00")) {
		t.Errorf("%s", got)
	}
}
