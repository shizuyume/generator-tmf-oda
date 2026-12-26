package when

import (
	"regexp"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // the time zone of the application, also where the system has none
)

var (
	day     = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`)
	instant = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$`)
	span    = regexp.MustCompile(`^([0-9]+)(m|h|d|w)$`)
	length  = map[string]time.Duration{"m": time.Minute, "h": time.Hour, "d": 24 * time.Hour, "w": 7 * 24 * time.Hour}
)

// Instant is how a moment is written: in UTC, to the millisecond.
const Instant = "2006-01-02T15:04:05.000Z07:00"

const century = 36525 * 24 * time.Hour // nothing waits longer

// Span reads 30m, 12h, 3d or 2w.
func Span(text string) (time.Duration, bool) {
	m := span.FindStringSubmatch(text)
	if m == nil {
		return 0, false
	}
	n, err := strconv.ParseInt(m[1], 10, 32)
	if err != nil || time.Duration(n) > century/length[m[2]] {
		return 0, false
	}
	return time.Duration(n) * length[m[2]], true
}

// Moment reads a moment; a day alone is none.
func Moment(v any) (time.Time, bool) {
	s, _ := v.(string)
	if !instant.MatchString(s) {
		return time.Time{}, false
	}
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04Z07:00"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Truncate(time.Millisecond), true
		}
	}
	return time.Time{}, false
}

func toDay(v any) (time.Time, bool) {
	s, _ := v.(string)
	if !day.MatchString(s) {
		return time.Time{}, false
	}
	t, err := time.Parse(time.DateOnly, s)
	return t, err == nil
}

// compareTime compares two moments. When one of them is a day, the days are compared, in zone.
func compareTime(a, b any, zone *time.Location) (int, bool) {
	x, xm := Moment(a)
	y, ym := Moment(b)
	if xm && ym {
		return x.Compare(y), true
	}
	dx, okx := dayIn(a, zone)
	dy, oky := dayIn(b, zone)
	return strings.Compare(dx, dy), okx && oky
}

func dayIn(v any, zone *time.Location) (string, bool) {
	if t, ok := Moment(v); ok {
		return t.In(zone).Format(time.DateOnly), true
	}
	t, ok := toDay(v)
	return t.Format(time.DateOnly), ok
}

// shift moves a moment. A day stays a day, so it only moves by whole days.
func shift(v any, text string, sign time.Duration) (any, bool) {
	by, ok := Span(text)
	if !ok {
		return nil, false
	}
	t, layout := time.Time{}, time.DateOnly
	if t, ok = toDay(v); !ok {
		layout = Instant
		t, ok = Moment(v)
	} else if by%(24*time.Hour) != 0 {
		return nil, false
	}
	if t = t.Add(sign * by).UTC(); !ok || t.Year() < 0 || t.Year() > 9999 {
		return nil, false
	}
	return t.Format(layout), true
}
