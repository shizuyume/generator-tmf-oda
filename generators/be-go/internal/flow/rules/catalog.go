package rules

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
)

// Catalog is everything a flow can be made of: what the components can do (capabilities/v1), the other
// flows, and the roles people have.
type Catalog struct {
	Components []*Component
	// Flows are the flows a step can run, by name.
	Flows map[string]FlowInfo
	// Roles are titles by id; nil when nobody could be asked, so no role is called unknown.
	Roles map[string]string

	resources map[string]*Resource
	events    map[string]*Event
	actions   map[string]*Action
	queries   map[string]*Query
}

// FlowInfo is what another flow has to know of one to run it.
type FlowInfo struct {
	Title string
	Ask   []Ask
}

// Component is one component with what it can do.
type Component struct {
	ID       string            `json:"component"`
	Title    string            `json:"title"`
	Language string            `json:"language"`
	Source   map[string]string `json:"source"`
	Revision string            `json:"revision"`
	BasePath string            `json:"basePath"`
	// Raw is the file itself, for GET /catalog.
	Raw json.RawMessage `json:"-"`
}

// Foreign is a system outside of the application.
func (c *Component) Foreign() bool { return c.Source["openapi"] != "" }

// Resource is a kind of record.
type Resource struct {
	Name      string `json:"-"` // <component>.<resource>
	Component *Component
	Title     string  `json:"title"`
	NameField Names   `json:"nameField"`
	Fields    *Fields `json:"fields"`
	States    *struct {
		Field string `json:"field"`
	} `json:"states"`
}

// Event is something that happens to a record.
type Event struct {
	Name       string `json:"-"`
	Component  *Component
	Title      string `json:"title"`
	Resource   string `json:"resource"`
	EventType  string `json:"eventType"`
	Exchange   string `json:"exchange"`
	At         string `json:"at"`
	Permission string `json:"permission"`
}

// Action is something a component does.
type Action struct {
	Name      string `json:"-"`
	Component *Component
	Title     string `json:"title"`
	Resource  string `json:"resource"`
	Kind      string `json:"kind"`
	Call      struct {
		Idempotent *bool  `json:"idempotent"`
		KeptFor    string `json:"keptFor"`
	} `json:"call"`
	Input      *Fields        `json:"input"`
	Output     *Fields        `json:"output"`
	Emits      []string       `json:"emits"`
	Refusals   []Refusal      `json:"refusals"`
	Undo       ActionUndo     `json:"undo"`
	Permission string         `json:"permission"`
	Example    map[string]any `json:"example"`
	Hidden     bool           `json:"hidden"`
	Retired    *struct {
		Instead string `json:"instead"`
	} `json:"retired"`
}

// Repeatable says that the same call sent twice is done once.
func (a *Action) Repeatable() bool { return a.Call.Idempotent == nil || *a.Call.Idempotent }

// Refusal is a reason a component gives for not doing something.
type Refusal struct {
	Code  string `json:"code"`
	Title string `json:"title"`
}

// Refusal is the refusal with this code, or nil.
func (a *Action) Refusal(code string) *Refusal {
	for i := range a.Refusals {
		if a.Refusals[i].Code == code {
			return &a.Refusals[i]
		}
	}
	return nil
}

// ActionUndo is how an action is taken back: by another one, or never.
type ActionUndo struct {
	Action string            `json:"action"`
	Input  map[string]string `json:"input"` // input.<name> or output.<name> of what is taken back
	Title  string            `json:"title"`
	Never  string            `json:"never"`
}

// Query finds records.
type Query struct {
	Name       string `json:"-"`
	Component  *Component
	Title      string   `json:"title"`
	Resource   string   `json:"resource"`
	Filters    []string `json:"filters"`
	Permission string   `json:"permission"`
}

// Field is a value: one of a record, an input, or an output.
type Field struct {
	Type     string         `json:"type"`
	Title    string         `json:"title"`
	At       string         `json:"at"`
	To       Names          `json:"to"`
	Of       *Fields        `json:"of"`
	Options  []Option       `json:"options"`
	Open     bool           `json:"open"`
	Hidden   bool           `json:"hidden"`
	Personal bool           `json:"personal"`
	Required bool           `json:"required"`
	Default  any            `json:"default"`
	Example  any            `json:"example"`
	With     map[string]any `json:"with"`
	Min      *json.Number   `json:"min"`
	Max      *json.Number   `json:"max"`
}

// Option is one value of a choice.
type Option struct {
	Value any    `json:"value"`
	Title string `json:"title"`
}

// Names is one name, several, or null.
type Names []string

// UnmarshalJSON reads "a", ["a", "b"] and null.
func (n *Names) UnmarshalJSON(data []byte) error {
	var one string
	if json.Unmarshal(data, &one) == nil {
		*n = nil
		if one != "" {
			*n = Names{one}
		}
		return nil
	}
	return json.Unmarshal(data, (*[]string)(n))
}

// Fields are fields by name, in the order they are listed.
type Fields struct {
	Names  []string
	byName map[string]*Field
}

// NewFields gives fields in the order of names.
func NewFields(names []string, byName map[string]*Field) *Fields {
	return &Fields{Names: names, byName: byName}
}

// UnmarshalJSON keeps the order.
func (f *Fields) UnmarshalJSON(data []byte) error {
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	if t, err := d.Token(); err != nil || t != json.Delim('{') {
		return fmt.Errorf("fields: not an object: %v", err)
	}
	f.byName = map[string]*Field{}
	for d.More() {
		name, err := d.Token()
		if err != nil {
			return err
		}
		field := &Field{}
		if err := d.Decode(field); err != nil {
			return err
		}
		f.Names = append(f.Names, name.(string))
		f.byName[name.(string)] = field
	}
	return nil
}

// Get is the field with this name, or nil.
func (f *Fields) Get(name string) *Field {
	if f == nil {
		return nil
	}
	return f.byName[name]
}

// NewCatalog reads the lists of capabilities.
func NewCatalog(lists ...[]byte) (*Catalog, error) {
	c := &Catalog{resources: map[string]*Resource{}, events: map[string]*Event{}, actions: map[string]*Action{}, queries: map[string]*Query{}}
	for _, data := range lists {
		if err := c.add(data); err != nil {
			return nil, err
		}
	}
	return c, nil
}

func (c *Catalog) add(data []byte) error {
	var list struct {
		Component
		Resources map[string]*Resource `json:"resources"`
		Events    map[string]*Event    `json:"events"`
		Actions   map[string]*Action   `json:"actions"`
		Queries   map[string]*Query    `json:"queries"`
	}
	if err := decode(data, &list); err != nil {
		return fmt.Errorf("capabilities: %w", err)
	}
	if list.ID == "" {
		return fmt.Errorf("capabilities: no component")
	}
	one := list.Component
	one.Raw = data
	c.Components = append(c.Components, &one)
	for name, r := range list.Resources {
		r.Name, r.Component = one.ID+"."+name, &one
		c.resources[r.Name] = r
	}
	for name, e := range list.Events {
		e.Name, e.Component, e.Resource = name, &one, one.ID+"."+e.Resource
		c.events[name] = e
	}
	for name, a := range list.Actions {
		a.Name, a.Component, a.Resource = name, &one, one.ID+"."+a.Resource
		c.actions[name] = a
	}
	for name, q := range list.Queries {
		q.Name, q.Component, q.Resource = name, &one, one.ID+"."+q.Resource
		c.queries[name] = q
	}
	return nil
}

// Resource, Event, Action and Query find by full name; nil when there is none.
func (c *Catalog) Resource(name string) *Resource { return c.resources[name] }

// Event is the event with this name.
func (c *Catalog) Event(name string) *Event { return c.events[name] }

// Action is the action with this name.
func (c *Catalog) Action(name string) *Action { return c.actions[name] }

// Query is the query with this name.
func (c *Catalog) Query(name string) *Query { return c.queries[name] }

// Component is the component with this id, or nil.
func (c *Catalog) Component(id string) *Component {
	for _, one := range c.Components {
		if one.ID == id {
			return one
		}
	}
	return nil
}

// With is the catalog with the flows and roles there are at the moment.
func (c *Catalog) With(flows map[string]FlowInfo, roles map[string]string) *Catalog {
	out := *c
	out.Flows, out.Roles = flows, roles
	return &out
}

// EventOf finds an event by the exchange it comes from and the type it says it is.
func (c *Catalog) EventOf(exchange, eventType string) *Event {
	for _, e := range c.events {
		if e.Exchange == exchange && e.EventType == eventType {
			return e
		}
	}
	return nil
}

// ComponentOf is the first part of a full name.
func ComponentOf(name string) string {
	id, _, _ := strings.Cut(name, ".")
	return id
}
