package rules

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
