package gen

import (
	"fmt"
	"slices"
	"strings"

	"tmfoda/internal/capability"
)

// Kinds of what is at a place of a record. They are the types of capabilities/v1, and object and
// any for what has none there.
const (
	KindText      = "text"
	KindNumber    = "number"
	KindInteger   = "integer"
	KindBoolean   = "boolean"
	KindDate      = "date"
	KindTime      = "time"
	KindDatetime  = "datetime"
	KindChoice    = "choice"
	KindMoney     = "money"
	KindQuantity  = "quantity"
	KindPeriod    = "period"
	KindReference = "reference"
	KindList      = "list"
	KindObject    = "object"
	KindAny       = "any" // the spec does not say
)

// Spot is what there is at a place of a record: a.b, list[] (every row), list[0], list[key=value].
type Spot struct {
	Place string
	In    *Model // whose attribute the last step is
	Field *Field // a value of its own
	Ref   *Ref   // an object, or a reference
	List  *Child // a list
	Rows  bool   // not the list itself but its rows: one or every
}

// Spot looks up what is at a place; the error says which part of it is not there.
func (m *Model) Spot(place string) (*Spot, error) {
	steps, by, err := capability.Steps(place)
	if err != nil {
		return nil, err
	}
	s := &Spot{Place: place, In: m}
	for i, step := range steps {
		if i > 0 {
			in := s.Model()
			if in == nil {
				return nil, fmt.Errorf("%s: %s.%s has no attributes", place, s.In.Class, steps[i-1].Key)
			}
			if s.List != nil && !s.Rows {
				return nil, fmt.Errorf("%s: %s is a list: write %s[] or %s[0]", place, steps[i-1].Key, steps[i-1].Key, steps[i-1].Key)
			}
			s = &Spot{Place: place, In: in}
		}
		if err := s.attribute(step.Key); err != nil {
			return nil, fmt.Errorf("%s: %w", place, err)
		}
		if step.Rows == "" {
			continue
		}
		if s.List == nil {
			return nil, fmt.Errorf("%s: %s is no list", place, step.Key)
		}
		s.Rows = true
		if name := by[i]; name != "" {
			if _, err := s.Model().Spot(name); err != nil {
				return nil, fmt.Errorf("%s: %w", place, err)
			}
		}
	}
	return s, nil
}

// attribute finds one of In by its name in JSON.
func (s *Spot) attribute(name string) error {
	if f := s.In.WireField(name); f != nil {
		s.Field = f
		return nil
	}
	for _, rf := range s.In.Refs {
		if rf.Wire == name {
			s.Ref = rf
			return nil
		}
	}
	for _, ch := range s.In.Children {
		if ch.Wire == name {
			s.List = ch
			return nil
		}
	}
	return fmt.Errorf("%s has no attribute %s", s.In.Class, name)
}

// Model is that of the object, or of the rows; nil for a value.
func (s *Spot) Model() *Model {
	switch {
	case s.Ref != nil:
		return s.Ref.Model
	case s.List != nil:
		return s.List.Model
	}
	return nil
}

// Kind is what kind of value there is.
func (s *Spot) Kind() string {
	switch {
	case s.List != nil && !s.Rows:
		return KindList
	case s.Ref != nil && s.Ref.Resource:
		return KindReference
	case s.Field != nil:
		return s.Field.Kind()
	}
	return s.Model().Stands()
}

// Kind is the kind of value a field has.
func (f *Field) Kind() string {
	switch f.Base {
	case TString:
		if len(f.Enum) > 0 {
			return KindChoice
		}
		if f.Format == KindDate || f.Format == KindTime {
			return f.Format
		}
		return KindText
	case TInt:
		return KindInteger
	case TFloat, TDecimal:
		return KindNumber
	case TBool:
		return KindBoolean
	case TTime:
		return KindDatetime
	}
	return KindAny
}

// Stands says what an object stands for, by the attributes it has: a quantity, money, a period, a reference.
func (m *Model) Stands() string {
	has := func(names ...string) bool {
		return !slices.ContainsFunc(names, func(name string) bool { return m.WireField(name) == nil })
	}
	switch {
	case has("amount", "units"):
		return KindQuantity
	case has("value", "unit") && slices.Contains([]string{TFloat, TDecimal, TInt}, m.WireField("value").Base):
		return KindMoney
	case has("startDateTime", "endDateTime"):
		return KindPeriod
	case m.RefLike, has("id", "@referredType"):
		return KindReference
	}
	return KindObject
}

// About is the resource of this API that a reference is about; nil = one of another API.
func (c *Component) About(s *Spot) *Resource {
	if s == nil || s.Kind() != KindReference {
		return nil
	}
	m := s.Model()
	for _, class := range []string{m.Class, m.Refers} {
		name := class
		for _, suffix := range []string{"RefOrValue", "Ref"} {
			if short, ok := strings.CutSuffix(class, suffix); ok {
				name = short
				break
			}
		}
		for _, r := range c.Resources {
			if r.Root == m || r.Name == name {
				return r
			}
		}
	}
	return nil
}
