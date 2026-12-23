package filter

import (
	"errors"
	"net/url"
	"reflect"
	"strings"
	"testing"
	"time"
)

var schema = &Schema{
	Table: "root",
	Attrs: map[string]Attr{
		"id":                     {Column: "id"},
		"name":                   {Column: "name"},
		"description":            {Column: "description"},
		"count":                  {Column: "count", Type: Number},
		"active":                 {Column: "active", Type: Boolean},
		"validFrom":              {Column: "valid_from", Type: Date},
		"@type":                  {Column: "at_type"},
		"createdDate":            {Column: "created_date", Type: Date},
		"validFor.startDateTime": {Column: "valid_for_start", Type: Date},
	},
	Refs: map[string]Ref{
		"category": {Table: "category_ref", FKColumn: "category_id", Attrs: map[string]Attr{"id": {Column: "ref_id"}, "name": {Column: "name"}}},
	},
	Arrays: map[string]Array{
		"item": {
			Table: "item", OwnerColumn: "root_id",
			Attrs: map[string]Attr{"name": {Column: "name"}, "qty": {Column: "qty", Type: Number}},
			Refs: map[string]Ref{
				"product": {Table: "product_ref", FKColumn: "product_id", Attrs: map[string]Attr{"id": {Column: "ref_id"}}},
			},
		},
	},
	Sortable:          map[string]string{"id": "id", "name": "name", "createdDate": "created_date", "@type": "at_type"},
	Reserved:          []string{"parentId"},
	NameColumn:        "name",
	DescriptionColumn: "description",
}

const (
	rootSub = `"root"."id" IN (SELECT "f0"."id" FROM "root" AS "f0"`
	itemSub = `"root"."id" IN (SELECT "f0"."root_id" FROM "item" AS "f0"`
)

// pairs builds url.Values keeping repeated keys.
func pairs(kv ...string) url.Values {
	q := url.Values{}
	for i := 0; i < len(kv); i += 2 {
		q.Add(kv[i], kv[i+1])
	}
	return q
}

func mustBuild(t *testing.T, q url.Values) *Query {
	t.Helper()
	out, err := Build(schema, q, Limits{})
	if err != nil {
		t.Fatalf("Build(%v): %v", q, err)
	}
	return out
}

func refused(t *testing.T, err error, part string) {
	t.Helper()
	var fe *Error
	if !errors.As(err, &fe) {
		t.Fatalf("want *Error containing %q, got %v", part, err)
	}
	if !strings.HasPrefix(fe.Error(), "Invalid filter: ") || !strings.Contains(fe.Error(), part) {
		t.Fatalf("error %q does not contain %q", fe.Error(), part)
	}
}

func date(s string) time.Time {
	d, ok := parseDate(s)
	if !ok {
		panic(s)
	}
	return d
}

// ---------------------------------------------------------------- Parse

func TestParseShapes(t *testing.T) {
	cases := []struct {
		src  string
		want Node
	}{
		{`$[?(@.state=='raised')]`, &Scope{Expr: &Cond{Path: []string{"state"}, Op: OpEq, Value: "raised"}}},
		{`$[?(@state="raised")]`, &Scope{Expr: &Cond{Path: []string{"state"}, Op: OpEq, Value: "raised"}}},
		{` $ [ ?( @.a == 1 ) ] `, &Scope{Expr: &Cond{Path: []string{"a"}, Op: OpEq, Value: 1.0}}},
		{`relatedParty[?(@.name=='mobile' && @.party.id=='1' && @.@type=='X')]`, &Scope{Array: "relatedParty", Expr: &And{Items: []Node{
			&Cond{Path: []string{"name"}, Op: OpEq, Value: "mobile"},
			&Cond{Path: []string{"party", "id"}, Op: OpEq, Value: "1"},
			&Cond{Path: []string{"@type"}, Op: OpEq, Value: "X"},
		}}}},
		{`$[?(@.a==1 || @.b==2 && @.c==3)]`, &Scope{Expr: &Or{Items: []Node{
			&Cond{Path: []string{"a"}, Op: OpEq, Value: 1.0},
			&And{Items: []Node{&Cond{Path: []string{"b"}, Op: OpEq, Value: 2.0}, &Cond{Path: []string{"c"}, Op: OpEq, Value: 3.0}}},
		}}}},
		{`$[?(!(@.a==1 || @.b==2))]`, &Scope{Expr: &Not{Item: &Or{Items: []Node{
			&Cond{Path: []string{"a"}, Op: OpEq, Value: 1.0}, &Cond{Path: []string{"b"}, Op: OpEq, Value: 2.0},
		}}}}},
		{`$[?(@.name=~/Gold/i)]`, &Scope{Expr: &Cond{Path: []string{"name"}, Op: OpContains, Value: "Gold", IgnoreCase: true}}},
		{`$[?(@.v=~/1\.5\/2\\/)]`, &Scope{Expr: &Cond{Path: []string{"v"}, Op: OpContains, Value: `1.5/2\`}}},
		{`$[?(@.v=~/a b-c/)]`, &Scope{Expr: &Cond{Path: []string{"v"}, Op: OpContains, Value: `a b-c`}}},
		{`$[?(@.validFor.startDateTime>'2026')]`, &Scope{Expr: &Cond{Path: []string{"validFor", "startDateTime"}, Op: OpGt, Value: "2026"}}},
	}
	for _, c := range cases {
		got, err := Parse(c.src, Limits{})
		if err != nil {
			t.Fatalf("Parse(%s): %v", c.src, err)
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("Parse(%s)\n got %#v\nwant %#v", c.src, got, c.want)
		}
	}
}

func TestParseEveryValueKindAndOperator(t *testing.T) {
	n, err := Parse(`$[?(@.a<-1.5 && @.b<=2e3 && @.c>0 && @.d>=1 && @.e!=true && @.f==false && @.g==null && @.h=='it\'s' && @.i!=null && @.j=="q\"x")]`, Limits{})
	if err != nil {
		t.Fatal(err)
	}
	var got [][2]any
	for _, it := range n.(*Scope).Expr.(*And).Items {
		c := it.(*Cond)
		got = append(got, [2]any{c.Op, c.Value})
	}
	want := [][2]any{
		{OpLt, -1.5}, {OpLte, 2000.0}, {OpGt, 0.0}, {OpGte, 1.0}, {OpNe, true}, {OpEq, false},
		{OpEq, nil}, {OpEq, "it's"}, {OpNe, nil}, {OpEq, `q"x`},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %v\nwant %v", got, want)
	}
}

func TestParseRefuses(t *testing.T) {
	lim := DefaultLimits()
	cases := [][2]string{
		{`$[?(@.a=='x)]`, "unterminated string"},
		{`$[?(@.a=~/x)]`, "unterminated /"},
		{`$[?(@.a=~/x\`, "unterminated /"},
		{`$[?(@.a==/x/)]`, `unexpected "/"`},
		{`/x/`, `unexpected "/"`},
		{`$[?(@.a=~/a.*/)]`, `escape "."`},
		{`$[?(@.a=~/a/g)]`, "only i"},
		{`$[?(@.a=~'x')]`, "=~ takes /text/"},
		{`$[?(@.a==b)]`, "expected a value"},
		{`$[?(@.a==))]`, "expected a value"},
		{`$[?(@.a==`, "missing value"},
		{`$[?(@.a)]`, "expected a comparison"},
		{`$[?(@.a 'x')]`, "expected a comparison"},
		{`$[?(@.)]`, "expected an attribute name"},
		{``, "expected an attribute name at 0"},
		{`$[?(@.a<null)]`, "null compares"},
		{`$[?(@.a==1)]x`, "unexpected text"},
		{`$[?(@.a==1)`, `expected "]"`},
		{`$[?(@.a==1`, `expected ")"`},
		{`$(@.a==1)`, `expected "["`},
		{`$[?(@.a#1)]`, `unexpected "#"`},
		{`$[?(@.a==1é)]`, `unexpected "é"`},
		{`$[?(@.a==1e999)]`, "bad number"},
		{`$[?((@.a==1)]`, `expected ")"`},
		{`$[?(a==1)]`, `expected "@"`},
		{`$[?(@.a=='` + strings.Repeat("x", lim.MaxLength) + `')]`, "longer than 2000"},
		{`$[?(` + strings.Repeat("!", lim.MaxDepth+1) + `@.a==1)]`, "nesting deeper than 10"},
		{`$[?(` + strings.Repeat("(", lim.MaxDepth+1) + `@.a==1` + strings.Repeat(")", lim.MaxDepth+1) + `)]`, "nesting deeper"},
		{`$[?(` + strings.TrimSuffix(strings.Repeat("@.a==1 || ", lim.MaxConditions+1), " || ") + `)]`, "more than 30 conditions"},
		// injection attempts are syntax errors, never SQL
		{`$[?(@.name=='x') OR 1=1 --]`, "expected"},
		{`$[?(@.name;DROP TABLE x=='x')]`, `unexpected ";"`},
	}
	for _, c := range cases {
		_, err := Parse(c[0], Limits{})
		refused(t, err, c[1])
	}
}

func TestParseLimitsAtTheEdge(t *testing.T) {
	lim := DefaultLimits()
	ok := []string{
		`$[?(` + strings.Repeat("!", lim.MaxDepth) + `@.a==1)]`,
		`$[?(` + strings.TrimSuffix(strings.Repeat("@.a==1 || ", lim.MaxConditions), " || ") + `)]`,
	}
	for _, src := range ok {
		if _, err := Parse(src, lim); err != nil {
			t.Errorf("Parse at the limit: %v", err)
		}
	}
	small := Limits{MaxLength: 10, MaxConditions: 1, MaxDepth: 1}
	_, err := Parse(`$[?(@.a==1)]`, small)
	refused(t, err, "longer than 10")
	_, err = Parse(`$[?(!!@a=1)]`, Limits{MaxDepth: 1})
	refused(t, err, "nesting deeper than 1")
	_, err = Parse(`$[?(@a=1||@b=2)]`, Limits{MaxConditions: 1})
	refused(t, err, "more than 1 conditions")
}

func TestErrorText(t *testing.T) {
	if got := (&Error{Msg: "x"}).Error(); got != "Invalid filter: x" {
		t.Errorf("got %q", got)
	}
}

func TestGuardRepanicsOnOtherPanics(t *testing.T) {
	defer func() {
		if r := recover(); r != "boom" {
			t.Errorf("recovered %v", r)
		}
	}()
	func() (err error) {
		defer guard(&err)
		panic("boom")
	}()
}

// ---------------------------------------------------------------- attribute style + sort

func TestAttributeConds(t *testing.T) {
	cases := []struct {
		key  string
		path []string
		op   Op
	}{
		{"lastUpdate.gte", []string{"lastUpdate"}, OpGte},
		{"item.name", []string{"item", "name"}, OpEq},
		{"a.eq", []string{"a"}, OpEq},
		{"a.ne", []string{"a"}, OpNe},
		{"a.gt", []string{"a"}, OpGt},
		{"a.lt", []string{"a"}, OpLt},
		{"a.lte", []string{"a"}, OpLte},
		{"eq", []string{"eq"}, OpEq},
		{"@type", []string{"@type"}, OpEq},
	}
	for _, c := range cases {
		path, op, conds := attributeConds(c.key, []string{"x", "", "y"})
		if !reflect.DeepEqual(path, c.path) || op != c.op || len(conds) != 2 || conds[1].Value != "y" {
			t.Errorf("%s: %v %v %v", c.key, path, op, conds)
		}
	}
	for key, want := range map[string]bool{"a": true, "@type": true, "a.@b.c_1": true, "a-b": false, "1a": false, "a..b": false, "": false, "@": false, "a.": false} {
		if isAttrPath(key) != want {
			t.Errorf("isAttrPath(%q) != %v", key, want)
		}
	}
}

func TestParseSort(t *testing.T) {
	got := parseSort([]string{"-a, +b", "c:desc,d", "e:ASC,,f:x"})
	want := []sortKey{{"a", true}, {"b", false}, {"c", true}, {"d", false}, {"e", false}, {"f:x", false}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %v", got)
	}
	if parseSort(nil) != nil {
		t.Error("nil sort")
	}
}

// ---------------------------------------------------------------- Build

func TestBuild(t *testing.T) {
	cases := []struct {
		name  string
		q     url.Values
		where []Clause
		order []string
	}{
		{
			"empty query and reserved/unknown keys add nothing",
			pairs("offset", "0", "limit", "20", "fields", "id", "parentId", "p", "name", "", "q", "", "nope", "x", "expand", "all"),
			nil, nil,
		},
		{
			"house filters name and q: escaped, case-insensitive contains",
			pairs("name", "A_b", "q", `50%\`),
			[]Clause{
				{`LOWER("root"."name") LIKE ? ESCAPE '\'`, []any{`%a\_b%`}},
				{`(LOWER("root"."name") LIKE ? ESCAPE '\' OR LOWER("root"."description") LIKE ? ESCAPE '\')`, []any{`%50\%\\%`, `%50\%\\%`}},
			},
			nil,
		},
		{
			"top-level scope with @type and a single ref",
			pairs("filter", `$[?(@.@type=='X' && @.category.id=='c1' && @.category.name=='n')]`),
			[]Clause{{
				rootSub + ` LEFT JOIN "category_ref" AS "f0_r0" ON "f0_r0"."id" = "f0"."category_id" WHERE ("f0"."at_type" = ? AND "f0_r0"."ref_id" = ? AND "f0_r0"."name" = ?))`,
				[]any{"X", "c1", "n"},
			}},
			nil,
		},
		{
			"array scope: one element for every condition, then a second scope",
			pairs("filter", `item[?(@.name=='a' && @.product.id=='p1')]`, "filter", `$[?(@.count>2)]`),
			[]Clause{
				{itemSub + ` LEFT JOIN "product_ref" AS "f0_r0" ON "f0_r0"."id" = "f0"."product_id" WHERE ("f0"."name" = ? AND "f0_r0"."ref_id" = ?))`, []any{"a", "p1"}},
				{`"root"."id" IN (SELECT "f1"."id" FROM "root" AS "f1" WHERE "f1"."count" > ?)`, []any{int64(2)}},
			},
			nil,
		},
		{
			"null, !=, ! and ||",
			pairs("filter", `$[?(!(@.description==null) || @.description!=null || @.name!='x')]`),
			[]Clause{{
				rootSub + ` WHERE (NOT ("f0"."description" IS NULL) OR "f0"."description" IS NOT NULL OR ("f0"."name" <> ? OR "f0"."name" IS NULL)))`,
				[]any{"x"},
			}},
			nil,
		},
		{
			"coercion to the column type",
			pairs("filter", `$[?(@.count=='3' && @.active=='true' && @.validFrom>='2026-09-01T07:00:00+07:00' && @.count<1.5 && @.name==12 && @.name!=true && @.active!=false && @.validFrom<"2026-09-01")]`),
			[]Clause{{
				rootSub + ` WHERE ("f0"."count" = ? AND "f0"."active" = ? AND "f0"."valid_from" >= ? AND "f0"."count" < ? AND "f0"."name" = ? AND ("f0"."name" <> ? OR "f0"."name" IS NULL) AND ("f0"."active" <> ? OR "f0"."active" IS NULL) AND "f0"."valid_from" < ?))`,
				[]any{int64(3), true, date("2026-09-01T07:00:00+07:00"), 1.5, "12", "true", false, date("2026-09-01")},
			}},
			nil,
		},
		{
			"contains: case-sensitive strpos, case-insensitive escaped LIKE",
			pairs("filter", `$[?(@.name=~/Ab/ && @.name=~/A%b_\\/i)]`),
			[]Clause{{
				rootSub + ` WHERE (strpos("f0"."name", ?) > 0 AND LOWER("f0"."name") LIKE ? ESCAPE '\'))`,
				[]any{"Ab", `%a\%b\_\\%`},
			}},
			nil,
		},
		{
			"wire name with a dot",
			pairs("validFor.startDateTime.gte", "2026-01-01T00:00:00Z"),
			[]Clause{{rootSub + ` WHERE "f0"."valid_for_start" >= ?)`, []any{date("2026-01-01T00:00:00Z")}}},
			nil,
		},
		{
			"attribute style: operators, any-of lists, repeats, one element per array",
			pairs("count.gte", "2", "id", "a,b", "description", "x", "description", "y", "item.name", "n", "item.qty.lt", "5", "category.id", "c1"),
			[]Clause{
				{
					rootSub + ` LEFT JOIN "category_ref" AS "f0_r0" ON "f0_r0"."id" = "f0"."category_id" WHERE ("f0_r0"."ref_id" = ? AND "f0"."count" >= ? AND "f0"."description" = ? AND "f0"."description" = ? AND ("f0"."id" = ? OR "f0"."id" = ?)))`,
					[]any{"c1", int64(2), "x", "y", "a", "b"},
				},
				{`"root"."id" IN (SELECT "f1"."root_id" FROM "item" AS "f1" WHERE ("f1"."name" = ? AND "f1"."qty" < ?))`, []any{"n", int64(5)}},
			},
			nil,
		},
		{
			"attribute style: ne with a comma is one literal value; @type key",
			pairs("description.ne", "a,b", "@type", "X"),
			[]Clause{{
				rootSub + ` WHERE ("f0"."at_type" = ? AND ("f0"."description" <> ? OR "f0"."description" IS NULL)))`,
				[]any{"X", "a,b"},
			}},
			nil,
		},
		{
			"unknown attribute-style keys are ignored, known ones still filter",
			pairs("nope", "x", "a-b", "1", "item.nope", "y", "category.nope", "z", "item", "i", "depth", "2", "count.gte", "3"),
			[]Clause{{rootSub + ` WHERE "f0"."count" >= ?)`, []any{int64(3)}}},
			nil,
		},
		{
			"filter= first, then attribute keys; house filters before both",
			pairs("item.name", "Content", "filter", `$[?(@.name=~/split/i)]`, "name", "s"),
			[]Clause{
				{`LOWER("root"."name") LIKE ? ESCAPE '\'`, []any{"%s%"}},
				{rootSub + ` WHERE LOWER("f0"."name") LIKE ? ESCAPE '\')`, []any{"%split%"}},
				{`"root"."id" IN (SELECT "f1"."root_id" FROM "item" AS "f1" WHERE "f1"."name" = ?)`, []any{"Content"}},
			},
			nil,
		},
		{
			"sort: -a,+b, a:desc across repeated params, qualified columns",
			pairs("sort", "-createdDate, +@type", "sort", "name:desc,id"),
			nil,
			[]string{`"root"."created_date" DESC`, `"root"."at_type" ASC`, `"root"."name" DESC`, `"root"."id" ASC`},
		},
		{
			"injection: quotes and SQL in values are bound data",
			pairs("filter", `$[?(@.name=="x' OR 1=1 --")]`, "name", `%' OR '1'='1`),
			[]Clause{
				{`LOWER("root"."name") LIKE ? ESCAPE '\'`, []any{`%\%' or '1'='1%`}},
				{rootSub + ` WHERE "f0"."name" = ?)`, []any{"x' OR 1=1 --"}},
			},
			nil,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := mustBuild(t, c.q)
			if !reflect.DeepEqual(got.Where, c.where) {
				t.Errorf("where\n got %#v\nwant %#v", got.Where, c.where)
			}
			if !reflect.DeepEqual(got.OrderBy, c.order) {
				t.Errorf("order\n got %#v\nwant %#v", got.OrderBy, c.order)
			}
			for _, w := range got.Where {
				if n := strings.Count(w.SQL, "?"); n != len(w.Args) {
					t.Errorf("%d placeholders for %d args in %s", n, len(w.Args), w.SQL)
				}
			}
		})
	}
}

func TestBuildRefuses(t *testing.T) {
	tooMany := url.Values{"filter": make([]string, 11)}
	for i := range tooMany["filter"] {
		tooMany["filter"][i] = `$[?(@.a==1)]`
	}
	cases := []struct {
		q    url.Values
		part string
	}{
		{pairs("filter", `$[?(@.nope=='x')]`), `unknown attribute "nope" in $ (filterable: @type, active, count, createdDate, description, id, name, validFor.startDateTime, validFrom, category.id, category.name)`},
		{pairs("filter", `$[?(@.category.nope=='x')]`), `unknown attribute "category.nope" in $`},
		{pairs("filter", `$[?(@.category=='x')]`), `unknown attribute "category" in $`},
		{pairs("filter", `$[?(@.item.name=='x')]`), `unknown attribute "item.name" in $`},
		{pairs("filter", `item[?(@.product.nope=='x')]`), `unknown attribute "product.nope" in item (filterable: name, qty, product.id)`},
		{pairs("filter", `item[?(@.createdDate>'2026')]`), `unknown attribute "createdDate" in item`},
		{pairs("filter", `party[?(@.name=='x')]`), `unknown list "party" (lists: item)`},
		{pairs("count", "many"), "count expects a number"},
		{pairs("count", "1."), "count expects a number"},
		{pairs("item.qty", "x"), "item.qty expects a number"},
		{pairs("filter", `$[?(@.count=~/1/)]`), "count: =~ only applies to text"},
		{pairs("filter", `item[?(@.qty=='many')]`), "item.qty expects a number"},
		{pairs("filter", `$[?(@.count==true)]`), "count expects a number"},
		{pairs("filter", `$[?(@.active=='yes')]`), `active expects true or false, got "yes"`},
		{pairs("filter", `$[?(@.active==1)]`), `active expects true or false, got 1`},
		{pairs("filter", `$[?(@.active>false)]`), "compare with == or != only"},
		{pairs("filter", `$[?(@.validFrom>'soon')]`), "expects an ISO 8601 date"},
		{pairs("filter", `$[?(@.validFrom==true)]`), "expects an ISO 8601 date, got true"},
		{pairs("filter", `$[?(@.validFrom==20260901)]`), "expects an ISO 8601 date, got 20260901"},
		{pairs("filter", `$[?(@.name=='x']`), "expected"},
		{pairs("filter", `$[?(@.name=~/a.*/)]`), "literal"},
		{pairs("filter", ""), "expected an attribute name"},
		{tooMany, "more than 10 filter= parameters"},
		{pairs("sort", "nope"), `cannot sort by "nope"`},
		{pairs("sort", "name;DROP TABLE x"), `cannot sort by "name;DROP TABLE x" (sortable: @type, createdDate, id, name)`},
		{pairs("id", strings.TrimSuffix(strings.Repeat("a,", 31), ",")), "id: more than 30 conditions"},
		{pairs("id", strings.Repeat("a", 2001)), "id: longer than 2000"},
	}
	for _, c := range cases {
		out, err := Build(schema, c.q, Limits{})
		if out != nil {
			t.Errorf("%v: got a query with the error", c.q)
		}
		refused(t, err, c.part)
	}
}

func TestBuildSchemaVariants(t *testing.T) {
	bare := &Schema{Table: `we"ird`, Attrs: map[string]Attr{"a": {Column: `c"ol`}}}
	_, err := Build(bare, pairs("filter", `x[?(@.a=='b')]`), Limits{})
	refused(t, err, `unknown list "x" (lists: none)`)

	// house filters without columns are ignored; identifiers are quoted with "" escaping
	out, err := Build(bare, pairs("q", "x", "name", "y", "a", "1"), Limits{})
	if err != nil {
		t.Fatal(err)
	}
	want := []Clause{{`"we""ird"."id" IN (SELECT "f0"."id" FROM "we""ird" AS "f0" WHERE "f0"."c""ol" = ?)`, []any{"1"}}}
	if !reflect.DeepEqual(out.Where, want) {
		t.Errorf("got %#v", out.Where)
	}

	// q with only a description column
	desc := &Schema{Table: "t", DescriptionColumn: "d"}
	out, _ = Build(desc, pairs("q", "X"), Limits{})
	if len(out.Where) != 1 || out.Where[0].SQL != `(LOWER("t"."d") LIKE ? ESCAPE '\')` || out.Where[0].Args[0] != "%x%" {
		t.Errorf("got %#v", out.Where)
	}

	// custom limits
	_, err = Build(schema, pairs("filter", `$[?(@.a==1)]`, "filter", `$[?(@.a==1)]`), Limits{MaxParams: 1})
	refused(t, err, "more than 1 filter=")
}

func TestCoerceAndHelpers(t *testing.T) {
	if got := coerce(Number, 1e300, "n"); got != 1e300 {
		t.Errorf("large number stays float: %v", got)
	}
	if got := coerce(Number, "-2.5e1", "n"); got != int64(-25) {
		t.Errorf("got %v", got)
	}
	if got := coerce(String, false, "s"); got != "false" {
		t.Errorf("got %v", got)
	}
	if jsonText(nil) != "null" {
		t.Error("jsonText(nil)")
	}
	for s, want := range map[string]bool{"1": true, "-1.5e3": true, "e5": false, "-": false, "": false, "1e": false, "1.": false, "+1": false} {
		if isNumber(s) != want {
			t.Errorf("isNumber(%q) != %v", s, want)
		}
	}
	for s, want := range map[string]bool{"2026-09-01": true, "2026-09-01T00:00:00Z": true, "2026-09-01T00:00:00.123+07:00": true, "2026-09-01T00:00:00": false, "2026": false} {
		if _, ok := parseDate(s); ok != want {
			t.Errorf("parseDate(%q) != %v", s, want)
		}
	}
}

func TestUnsupportedExpression(t *testing.T) {
	// a hand-built AST with a nested Scope is refused, not mis-translated
	err := func() (err error) {
		defer guard(&err)
		c := &scopeSQL{node: schema.rootNode(), alias: "f0", label: "$", refAl: map[string]string{}}
		c.expr(&Scope{})
		return nil
	}()
	refused(t, err, "unsupported expression")
}
