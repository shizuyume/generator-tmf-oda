package rules

import (
	"fmt"
	"slices"
	"strconv"
	"time"
)

// schedule: a flow that begins by itself needs days that exist.
func (c *checker) schedule(s *Schedule) {
	switch {
	case s.Every == "week" && !allDays(s.On, false), s.Every == "month" && !allDays(s.On, true):
		c.bad(nil, "start.schedule.on", "start-missing", nil)
	}
}

func allDays(on []any, numbers bool) bool {
	for _, d := range on {
		if _, name := d.(string); name == numbers {
			return false
		}
	}
	return len(on) > 0
}

var weekdays = []string{"sun", "mon", "tue", "wed", "thu", "fri", "sat"}

// Next is the first moment after t at which the flow begins by itself, by the clock of zone. A month without
// that day has its last one instead; an hour that a change to summer time skips is the one after it.
// Zero: there is none, because the days say nothing.
func (s *Schedule) Next(t time.Time, zone *time.Location) time.Time {
	at, err := time.Parse("15:04", s.At)
	if err != nil {
		return time.Time{}
	}
	t = t.In(zone)
	for i := range 64 { // every month has one within two
		day := time.Date(t.Year(), t.Month(), t.Day()+i, at.Hour(), at.Minute(), 0, 0, zone)
		if s.on(time.Date(t.Year(), t.Month(), t.Day()+i, 12, 0, 0, 0, time.UTC)) && day.After(t) {
			return day
		}
	}
	return time.Time{}
}

// on says whether it is one of the days.
func (s *Schedule) on(day time.Time) bool {
	switch s.Every {
	case "day":
		return true
	case "week":
		return slices.Contains(s.On, any(weekdays[day.Weekday()]))
	case "month":
		last := day.AddDate(0, 0, 1).Month() != day.Month()
		return slices.ContainsFunc(s.On, func(d any) bool {
			n, err := strconv.Atoi(fmt.Sprint(d)) // a number as it was read
			return err == nil && (n == day.Day() || last && n > day.Day())
		})
	}
	return false
}
