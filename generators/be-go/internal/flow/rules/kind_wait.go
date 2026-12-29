package rules

import (
	"time"

	"tmfoda/internal/when"
)

// A wait for a time.
func init() {
	register("wait", &kind{
		about: About{Icon: "Hourglass", Group: "wait", Title: words("Tunggu waktu", "Wait"), Hint: words("Berhenti selama waktu tertentu.", "Stops for some time."),
			Says: words("Tunggu {for}", "Wait {for}"), Parts: []Part{{At: "for", Kind: "span", Title: words("Berapa lama", "How long")}, {At: "until", Kind: "value", Title: words("Sampai", "Until")}},
			Exits: []AboutExit{{At: "next", Main: true}}},
		waits: true,
		exits: next,
		reads: func(s *Step) []read {
			if s.Until == nil {
				return nil
			}
			return []read{{at: "until", value: s.Until}}
		},
		check: func(c *checker, s *Step) {
			if s.For == "" && s.Until == nil {
				c.bad(s, "for", "input-required", map[string]any{"title": c.said("Berapa lama", "How long")})
			}
			c.span(s, "for", s.For, "365d")
			if v := c.value(s.Until, c.place(s)); s.Until != nil && v != nil && v.Type != "date" && v.Type != "datetime" && v.Type != "text" {
				c.bad(s, "until", "input-type", map[string]any{"title": v.Title})
			}
		},
		enter: func(m *Machine, v *Visit, s *Step) {
			until := m.after(s.For)
			if s.Until != nil {
				at, ok := m.moment(s.Until, v.Place)
				if !ok {
					m.stick(v, "input", map[string]any{"title": s.Called()})
					return
				}
				until = &at
			}
			v.State, v.Wait, v.Due = WaitsFor, &Wait{Kind: "time", Until: until}, until
		},
		due: func(m *Machine, v *Visit, s *Step) {
			if v.Wait.Until != nil && m.Now.Before(*v.Wait.Until) {
				v.Due = v.Wait.Until
				return
			}
			m.finish(v, way{state: Done, exit: "next", target: s.Next, code: "chosen", params: map[string]any{"exit": "next"}})
		},
		skip: skipToNext,
	})
}

// moment is a time in the data; a day begins at midnight where the application is.
func (m *Machine) moment(expression map[string]any, place string) (time.Time, bool) {
	v, clear := when.Value(expression, m.scope(place))
	if !clear {
		return time.Time{}, false
	}
	if t, ok := when.Moment(v); ok {
		return t, true
	}
	text, _ := v.(string)
	zone := m.Zone
	if zone == nil {
		zone = time.UTC
	}
	t, err := time.ParseInLocation(time.DateOnly, text, zone)
	return t, err == nil
}
