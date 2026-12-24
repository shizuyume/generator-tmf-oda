// Package filter implements TMF630 list filtering: attribute-style query keys
// (`state=raised`, `lastUpdate.gte=…`, `policy.name=Roaming`), JSONPath `filter=` expressions
// (`$[?(@.state=='raised')]`, `policy[?(@.name=='Roaming' && @.id=='p1')]`), the house filters
// `name` / `q`, and `sort`. Build translates them into parameterized PostgreSQL fragments for
// GORM's `db.Where(sql, args...)`; Match evaluates a parsed filter against a decoded JSON object.
//
// Every scope becomes `"<root>"."id" IN (SELECT …)`, so the rows of a match keep their full
// collections (a filter on policy[] never drops the other policies of a match). Attribute-style
// keys the resource cannot filter on are ignored (a client or conformance kit sending an extra
// parameter still gets its list); a `filter=` expression is explicit, so there an unknown
// attribute, bad syntax or a wrong value type is an *Error (HTTP 400) — as is a wrong value for
// a known attribute key. User values only ever travel as bound arguments.
package filter

import (
	"math"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Type is the column type a filter value is coerced to.
type Type int

// Attribute types.
const (
	String Type = iota
	Number
	Boolean
	Date
	Integer // a Number in a whole-number column
)

// Attr maps a wire attribute to an (unquoted) SQL column.
type Attr struct {
	Column string
	Type   Type
}

// Ref is a single many-to-one reference: the scope table's FKColumn points at Table.id.
type Ref struct {
	Table, FKColumn string
	Attrs           map[string]Attr
}

// Array is an embedded list: rows of Table whose OwnerColumn points at the root's id.
type Array struct {
	Table, OwnerColumn string
	Attrs              map[string]Attr
	Refs               map[string]Ref
}

// Schema is the whitelist a resource can be filtered and sorted on.
type Schema struct {
	Table    string            // root table
	Attrs    map[string]Attr   // wire name → column ("name", "@type", "validFor.startDateTime")
	Refs     map[string]Ref    // wire name of a single ref → joined table
	Arrays   map[string]Array  // wire name of an embedded list
	Sortable map[string]string // wire name → column
	Reserved []string          // extra query keys that are never attribute filters
	// Columns of the house filters ?name= and ?q=; empty = unsupported (param ignored).
	NameColumn, DescriptionColumn string
}

// Clause is one condition for db.Where(SQL, Args...), with `?` placeholders.
type Clause struct {
	SQL  string
	Args []any
}

// Query is what Build produces: Where clauses to AND, and ORDER BY items (`"t"."col" DESC`).
type Query struct {
	Where   []Clause
	OrderBy []string
}

// reserved query keys that are never attribute filters.
var reserved = []string{"fields", "offset", "limit", "sort", "filter", "q", "name"}

// quote quotes an SQL identifier.
func quote(id string) string {
	return `"` + strings.ReplaceAll(id, `"`, `""`) + `"`
}

func col(alias, column string) string { return quote(alias) + "." + quote(column) }

// node is a scope's rows: the root or an array element, with their attrs and refs.
type node struct {
	attrs map[string]Attr
	refs  map[string]Ref
}

func (s *Schema) rootNode() node { return node{attrs: s.Attrs, refs: s.Refs} }
func (a Array) asNode() node     { return node{attrs: a.Attrs, refs: a.Refs} }
func joinPath(p []string) string { return strings.Join(p, ".") }
func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// resolve finds path in a node: an attribute (whose wire name may contain dots) or `ref.attr`
// (one level of single ref). ref == "" for an own attribute.
func (n node) resolve(path []string) (ref string, a Attr, ok bool) {
	if a, ok := n.attrs[joinPath(path)]; ok {
		return "", a, true
	}
	for i := 1; i < len(path); i++ {
		r, ok := n.refs[joinPath(path[:i])]
		if !ok {
			continue
		}
		if a, ok := r.Attrs[joinPath(path[i:])]; ok {
			return joinPath(path[:i]), a, true
		}
	}
	return "", Attr{}, false
}

func (n node) known() []string {
	out := sortedKeys(n.attrs)
	for _, r := range sortedKeys(n.refs) {
		for _, a := range sortedKeys(n.refs[r].Attrs) {
			out = append(out, r+"."+a)
		}
	}
	return out
}

// scopeSQL compiles one scope; joins are added in order of first use.
type scopeSQL struct {
	node  node
	alias string
	label string // "$" or the array's wire name
	joins []string
	refAl map[string]string
	args  []any
}

func (c *scopeSQL) column(path []string) (string, Attr) {
	ref, a, ok := c.node.resolve(path)
	if !ok {
		fail(`unknown attribute "%s" in %s (filterable: %s)`, joinPath(path), c.label, strings.Join(c.node.known(), ", "))
	}
	if ref == "" {
		return col(c.alias, a.Column), a
	}
	al, seen := c.refAl[ref]
	if !seen {
		al = c.alias + "_r" + strconv.Itoa(len(c.joins))
		c.refAl[ref] = al
		c.joins = append(c.joins, ref)
	}
	return col(al, a.Column), a
}

func likeEscape(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

func containsCI(column, text string) (string, any) {
	return "LOWER(" + column + `) LIKE ? ESCAPE '\'`, "%" + likeEscape(strings.ToLower(text)) + "%"
}

func (c *scopeSQL) cond(e *Cond) string {
	column, a := c.column(e.Path)
	label := joinPath(e.Path)
	if c.label != "$" {
		label = c.label + "." + label
	}
	if e.Op == OpContains {
		if a.Type != String {
			fail("%s: =~ only applies to text attributes", label)
		}
		text, _ := e.Value.(string)
		if e.IgnoreCase {
			sql, arg := containsCI(column, text)
			c.args = append(c.args, arg)
			return sql
		}
		c.args = append(c.args, text)
		return "strpos(" + column + ", ?) > 0"
	}
	if e.Value == nil {
		if e.Op == OpEq {
			return column + " IS NULL"
		}
		return column + " IS NOT NULL"
	}
	if a.Type == Boolean && e.Op != OpEq && e.Op != OpNe {
		fail("%s: true / false compare with == or != only", label)
	}
	c.args = append(c.args, coerce(a.Type, e.Value, label))
	// != keeps rows where the attribute is absent, as JSONPath does
	if e.Op == OpNe {
		return "(" + column + " <> ? OR " + column + " IS NULL)"
	}
	op := string(e.Op)
	if e.Op == OpEq {
		op = "="
	}
	return column + " " + op + " ?"
}

func (c *scopeSQL) expr(e Node) string {
	switch e := e.(type) {
	case *Cond:
		return c.cond(e)
	case *Not:
		return "NOT (" + c.expr(e.Item) + ")"
	case *And:
		return c.list(e.Items, " AND ")
	case *Or:
		return c.list(e.Items, " OR ")
	default:
		fail("unsupported expression %T", e)
		return ""
	}
}

func (c *scopeSQL) list(items []Node, sep string) string {
	parts := make([]string, len(items))
	for i, it := range items {
		parts[i] = c.expr(it)
	}
	return "(" + strings.Join(parts, sep) + ")"
}

// scopeClause turns one scope into `"<root>"."id" IN (SELECT …)`.
func (s *Schema) scopeClause(sc *Scope, n int) Clause {
	c := &scopeSQL{alias: "f" + strconv.Itoa(n), label: "$", refAl: map[string]string{}}
	table, selectCol := s.Table, "id"
	if sc.Array == "" {
		c.node = s.rootNode()
	} else {
		arr, ok := s.Arrays[sc.Array]
		if !ok {
			lists := "none"
			if len(s.Arrays) > 0 {
				lists = strings.Join(sortedKeys(s.Arrays), ", ")
			}
			fail(`unknown list "%s" (lists: %s)`, sc.Array, lists)
		}
		c.node, c.label = arr.asNode(), sc.Array
		table, selectCol = arr.Table, arr.OwnerColumn
	}
	where := c.expr(sc.Expr)
	var b strings.Builder
	b.WriteString(col(s.Table, "id") + " IN (SELECT " + col(c.alias, selectCol) + " FROM " + quote(table) + " AS " + quote(c.alias))
	for _, ref := range c.joins {
		r, al := c.node.refs[ref], c.refAl[ref]
		b.WriteString(" LEFT JOIN " + quote(r.Table) + " AS " + quote(al) + " ON " + col(al, "id") + " = " + col(c.alias, r.FKColumn))
	}
	b.WriteString(" WHERE " + where + ")")
	return Clause{SQL: b.String(), Args: c.args}
}

func numberText(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }

// isNumber matches `-?\d+(\.\d+)?([eE][-+]?\d+)?` exactly.
func isNumber(s string) bool {
	d := strings.TrimPrefix(s, "-")
	return d != "" && isDigit(d[0]) && scanNumber(s) == len(s)
}

// parseDate accepts RFC 3339 (with or without fraction) and a plain YYYY-MM-DD (UTC midnight).
func parseDate(s string) (time.Time, bool) {
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t, true
	}
	if t, err := time.Parse(time.DateOnly, s); err == nil {
		return t, true
	}
	return time.Time{}, false
}

// coerce converts a filter value (string, float64 or bool) to the column type.
func coerce(t Type, v any, label string) any {
	switch t {
	case Number, Integer:
		switch x := v.(type) {
		case float64:
			return numberArg(t, x, label)
		case string:
			if isNumber(x) {
				if f, err := strconv.ParseFloat(x, 64); err == nil {
					return numberArg(t, f, label)
				}
			}
		}
		fail("%s expects a number, got %s", label, jsonText(v))
	case Boolean:
		switch x := v.(type) {
		case bool:
			return x
		case string:
			if x == "true" || x == "false" {
				return x == "true"
			}
		}
		fail("%s expects true or false, got %s", label, jsonText(v))
	case Date:
		if s, ok := v.(string); ok {
			if d, ok := parseDate(s); ok {
				return d
			}
		}
		fail("%s expects an ISO 8601 date, got %s", label, jsonText(v))
	}
	switch x := v.(type) {
	case float64:
		return numberText(x)
	case bool:
		return strconv.FormatBool(x)
	default:
		return v
	}
}

// numberArg keeps integral values integral, so they bind to integer columns too.
func numberArg(t Type, f float64, label string) any {
	if t == Integer && math.Abs(f) >= 1<<63 {
		fail("%s: %s is out of range", label, numberText(f))
	}
	if f == math.Trunc(f) && math.Abs(f) < 1<<53 {
		return int64(f)
	}
	return f
}

func jsonText(v any) string {
	switch x := v.(type) {
	case string:
		return strconv.Quote(x)
	case float64:
		return numberText(x)
	case bool:
		return strconv.FormatBool(x)
	}
	return "null"
}

// anyOf: comma lists mean "any of" for equality (`state=raised,cleared`).
func anyOf(c *Cond) Node {
	s, _ := c.Value.(string)
	if c.Op != OpEq || !strings.Contains(s, ",") {
		return c
	}
	parts := strings.Split(s, ",")
	items := make([]Node, len(parts))
	for i, p := range parts {
		items[i] = &Cond{Path: c.Path, Op: c.Op, Value: p}
	}
	return &Or{Items: items}
}

func countConds(n Node) int {
	if o, ok := n.(*Or); ok {
		return len(o.Items)
	}
	return 1
}

func all(items []Node) Node {
	if len(items) == 1 {
		return items[0]
	}
	return &And{Items: items}
}

// attributeScopes groups attribute-style keys per scope: `policy.name=x&policy.id=1` → one
// policy element. Keys that are not attribute paths of this resource are skipped.
func (s *Schema) attributeScopes(q url.Values, lim Limits) []*Scope {
	skip := map[string]bool{}
	for _, k := range reserved {
		skip[k] = true
	}
	for _, k := range s.Reserved {
		skip[k] = true
	}
	var root []Node
	perArray := map[string][]Node{}
	for _, key := range sortedKeys(q) {
		if skip[key] || !isAttrPath(key) {
			continue
		}
		path, _, conds := attributeConds(key, q[key])
		if len(conds) == 0 {
			continue
		}
		array := ""
		if arr, ok := s.Arrays[path[0]]; ok && len(path) > 1 {
			if _, _, ok := arr.asNode().resolve(path[1:]); ok {
				array = path[0]
			}
		}
		if array == "" {
			if _, _, ok := s.rootNode().resolve(path); !ok {
				continue
			}
		}
		n := 0
		for _, c := range conds {
			if len(c.Value.(string)) > lim.MaxLength {
				fail("%s: longer than %d characters", key, lim.MaxLength)
			}
			if array != "" {
				c.Path = path[1:]
			}
			e := anyOf(c)
			n += countConds(e)
			if array == "" {
				root = append(root, e)
			} else {
				perArray[array] = append(perArray[array], e)
			}
		}
		if n > lim.MaxConditions {
			fail("%s: more than %d conditions", key, lim.MaxConditions)
		}
	}
	var scopes []*Scope
	if len(root) > 0 {
		scopes = append(scopes, &Scope{Expr: all(root)})
	}
	for _, a := range sortedKeys(perArray) {
		scopes = append(scopes, &Scope{Array: a, Expr: all(perArray[a])})
	}
	return scopes
}

// Build translates a list query into WHERE clauses and ORDER BY items. Zero Limits fields
// take the DefaultLimits value. Client errors are *Error (HTTP 400). Order of clauses: house
// filters (name, q), filter= params in request order, then attribute-style keys (root first,
// then each list, by name). No default ordering is added.
func Build(s *Schema, q url.Values, lim Limits) (*Query, error) {
	out := &Query{}
	if err := s.build(out, q, lim.orDefaults()); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Schema) build(out *Query, q url.Values, lim Limits) (err error) {
	defer guard(&err)

	// house filters
	for _, k := range []string{"name", "q"} {
		if len(q.Get(k)) > lim.MaxLength {
			fail("%s: longer than %d characters", k, lim.MaxLength)
		}
	}
	if name := q.Get("name"); name != "" && s.NameColumn != "" {
		sql, arg := containsCI(col(s.Table, s.NameColumn), name)
		out.Where = append(out.Where, Clause{SQL: sql, Args: []any{arg}})
	}
	if text := q.Get("q"); text != "" {
		var parts []string
		var args []any
		for _, c := range []string{s.NameColumn, s.DescriptionColumn} {
			if c == "" {
				continue
			}
			sql, arg := containsCI(col(s.Table, c), text)
			parts = append(parts, sql)
			args = append(args, arg)
		}
		if len(parts) > 0 {
			out.Where = append(out.Where, Clause{SQL: "(" + strings.Join(parts, " OR ") + ")", Args: args})
		}
	}

	filters := q["filter"]
	if len(filters) > lim.MaxParams {
		fail("more than %d filter= parameters", lim.MaxParams)
	}
	var scopes []*Scope
	for _, f := range filters {
		scopes = append(scopes, parseScope(f, lim))
	}
	scopes = append(scopes, s.attributeScopes(q, lim)...)
	for i, sc := range scopes {
		out.Where = append(out.Where, s.scopeClause(sc, i))
	}

	for _, k := range parseSort(q["sort"]) {
		c, ok := s.Sortable[k.attr]
		if !ok {
			fail(`cannot sort by "%s" (sortable: %s)`, k.attr, strings.Join(sortedKeys(s.Sortable), ", "))
		}
		dir := " ASC"
		if k.desc {
			dir = " DESC"
		}
		out.OrderBy = append(out.OrderBy, col(s.Table, c)+dir)
	}
	return nil
}
