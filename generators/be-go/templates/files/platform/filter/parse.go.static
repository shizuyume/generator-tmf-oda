package filter

import (
	"fmt"
	"strconv"
	"strings"
	"unicode"
)

// JSONPath subset (TMF630 Part 5):
//
//	filter  := '$' '[' '?(' expr ')' ']'  |  name '[' '?(' expr ')' ']'
//	expr    := and ('||' and)*            and := unary ('&&' unary)*
//	unary   := '!' unary | '(' expr ')' | path op value
//	path    := '@' '.' seg ('.' seg)*     (also `@name`); seg := name | '@' name  (@type)
//	op      := == (or =)  !=  <  <=  >  >=  =~
//	value   := 'text' | "text" | number | true | false | null | /literal/[i]   (/…/ with =~ only)
//
// `=~ /text/i` is "contains" (case-insensitive with i). The text is a literal: regex
// metacharacters must be escaped (`/1\.5/`), anything else is refused — no regex engine runs.

// Op is a comparison operator of a condition.
type Op string

// Operators of a Cond.
const (
	OpEq       Op = "=="
	OpNe       Op = "!="
	OpLt       Op = "<"
	OpLte      Op = "<="
	OpGt       Op = ">"
	OpGte      Op = ">="
	OpContains Op = "contains"
)

// Node is a parsed filter: a *Scope (what Parse returns) or one of its expressions
// (*And, *Or, *Not, *Cond).
type Node interface{ node() }

// Scope is one `filter=` value. Array == "" is the resource itself (`$`), otherwise the wire
// name of an embedded list whose SAME element must satisfy Expr.
type Scope struct {
	Array string
	Expr  Node
}

// And holds when every item holds.
type And struct{ Items []Node }

// Or holds when any item holds.
type Or struct{ Items []Node }

// Not negates its item.
type Not struct{ Item Node }

// Cond is `@.path op value`. Value is string, float64, bool or nil (null).
// IgnoreCase applies to OpContains only (`/…/i`).
type Cond struct {
	Path       []string
	Op         Op
	Value      any
	IgnoreCase bool
}

func (*Scope) node() {}
func (*And) node()   {}
func (*Or) node()    {}
func (*Not) node()   {}
func (*Cond) node()  {}

// Error is a client error (bad filter, sort or value): answer HTTP 400.
type Error struct{ Msg string }

func (e *Error) Error() string { return "Invalid filter: " + e.Msg }

// fail aborts parsing/translation; recovered by the exported entry points (guard).
func fail(format string, a ...any) {
	panic(&Error{Msg: fmt.Sprintf(format, a...)})
}

// guard turns a fail() panic into a returned *Error; any other panic propagates.
func guard(err *error) {
	if r := recover(); r != nil {
		fe, ok := r.(*Error)
		if !ok {
			panic(r)
		}
		*err = fe
	}
}

// Limits bound the work one request can ask for.
type Limits struct {
	MaxLength     int // characters in one filter= value
	MaxParams     int // filter= params per request
	MaxConditions int // conditions in one filter= value (and per attribute-style key)
	MaxDepth      int // nesting of ( ) and !
}

// DefaultLimits are the limits of the NestJS implementation.
func DefaultLimits() Limits {
	return Limits{MaxLength: 2000, MaxParams: 10, MaxConditions: 30, MaxDepth: 10}
}

// orDefaults fills zero (or negative) fields from DefaultLimits.
func (l Limits) orDefaults() Limits {
	d := DefaultLimits()
	if l.MaxLength <= 0 {
		l.MaxLength = d.MaxLength
	}
	if l.MaxParams <= 0 {
		l.MaxParams = d.MaxParams
	}
	if l.MaxConditions <= 0 {
		l.MaxConditions = d.MaxConditions
	}
	if l.MaxDepth <= 0 {
		l.MaxDepth = d.MaxDepth
	}
	return l
}

type tokKind int

const (
	tSym tokKind = iota
	tName
	tStr
	tNum
	tKw
	tRe
)

type tok struct {
	k   tokKind
	s   string  // sym, name, str, kw, re text
	n   float64 // num
	i   bool    // re: /…/i
	pos int
}

var symbols = []string{"&&", "||", "==", "!=", "<=", ">=", "=~", "?(", "$", "@", "[", "]", "(", ")", ".", "!", "<", ">", "="}

const regexMeta = `.*+?^${}()|[]\`

func isDigit(c byte) bool  { return c >= '0' && c <= '9' }
func isLetter(c byte) bool { return c == '_' || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') }

func regexLiteral(src string, at int) string {
	var b strings.Builder
	for i := 0; i < len(src); i++ {
		c := src[i]
		switch {
		case c == '\\':
			// the tokenizer ends a literal only on an unescaped "/", so a \ always has a next char
			b.WriteByte(src[i+1])
			i++
		case strings.IndexByte(regexMeta, c) >= 0:
			fail(`=~ takes a literal text: escape "%c" (at %d) — patterns are not supported`, c, at+i)
		default:
			b.WriteByte(c)
		}
	}
	return b.String()
}

func scanNumber(src string) int {
	i := 0
	if i < len(src) && src[i] == '-' {
		i++
	}
	for i < len(src) && isDigit(src[i]) {
		i++
	}
	if i+1 < len(src) && src[i] == '.' && isDigit(src[i+1]) {
		i++
		for i < len(src) && isDigit(src[i]) {
			i++
		}
	}
	if i < len(src) && (src[i] == 'e' || src[i] == 'E') {
		j := i + 1
		if j < len(src) && (src[j] == '+' || src[j] == '-') {
			j++
		}
		if j < len(src) && isDigit(src[j]) {
			for j < len(src) && isDigit(src[j]) {
				j++
			}
			i = j
		}
	}
	return i
}

func tokenize(src string) []tok {
	var toks []tok
	i := 0
	for i < len(src) {
		c := src[i]
		if c < 0x80 && unicode.IsSpace(rune(c)) {
			i++
			continue
		}
		switch {
		case c == '\'' || c == '"':
			var b strings.Builder
			j := i + 1
			for j < len(src) && src[j] != c {
				if src[j] == '\\' && j+1 < len(src) {
					b.WriteByte(src[j+1])
					j += 2
				} else {
					b.WriteByte(src[j])
					j++
				}
			}
			if j >= len(src) {
				fail("unterminated string at %d", i)
			}
			toks = append(toks, tok{k: tStr, s: b.String(), pos: i})
			i = j + 1
		case c == '/':
			// a /literal/ only directly after =~
			if len(toks) == 0 || toks[len(toks)-1].k != tSym || toks[len(toks)-1].s != "=~" {
				fail(`unexpected "/" at %d`, i)
			}
			j := i + 1
			for j < len(src) && src[j] != '/' {
				if src[j] == '\\' {
					j += 2
				} else {
					j++
				}
			}
			if j >= len(src) {
				fail("unterminated /…/ at %d", i)
			}
			body := src[i+1 : j]
			k := j + 1
			for k < len(src) && src[k] >= 'a' && src[k] <= 'z' {
				k++
			}
			flags := src[j+1 : k]
			if flags != "" && flags != "i" {
				fail("unsupported /…/%s flags (only i)", flags)
			}
			toks = append(toks, tok{k: tRe, s: regexLiteral(body, i+1), i: flags == "i", pos: i})
			i = k
		case isDigit(c) || (c == '-' && i+1 < len(src) && isDigit(src[i+1])):
			n := scanNumber(src[i:])
			v, err := strconv.ParseFloat(src[i:i+n], 64)
			if err != nil { // out of float64 range
				fail("bad number at %d", i)
			}
			toks = append(toks, tok{k: tNum, n: v, pos: i})
			i += n
		case isLetter(c):
			j := i + 1
			for j < len(src) && (isLetter(src[j]) || isDigit(src[j])) {
				j++
			}
			v := src[i:j]
			if v == "true" || v == "false" || v == "null" {
				toks = append(toks, tok{k: tKw, s: v, pos: i})
			} else {
				toks = append(toks, tok{k: tName, s: v, pos: i})
			}
			i = j
		default:
			sym := ""
			for _, s := range symbols {
				if strings.HasPrefix(src[i:], s) {
					sym = s
					break
				}
			}
			if sym == "" {
				r := []rune(src[i:])[0]
				fail(`unexpected "%c" at %d`, r, i)
			}
			toks = append(toks, tok{k: tSym, s: sym, pos: i})
			i += len(sym)
		}
	}
	return toks
}

type parser struct {
	toks       []tok
	src        string
	pos        int
	conditions int
	lim        Limits
}

func (p *parser) peek() *tok {
	if p.pos < len(p.toks) {
		return &p.toks[p.pos]
	}
	return nil
}

func (p *parser) at() int {
	if t := p.peek(); t != nil {
		return t.pos
	}
	return len(p.src)
}

func (p *parser) isSym(v string) bool {
	t := p.peek()
	return t != nil && t.k == tSym && t.s == v
}

func (p *parser) expectSym(v string) {
	if !p.isSym(v) {
		fail(`expected "%s" at %d`, v, p.at())
	}
	p.pos++
}

func (p *parser) name() string {
	t := p.peek()
	if t == nil || t.k != tName {
		fail("expected an attribute name at %d", p.at())
	}
	p.pos++
	return t.s
}

// segment is `name` or a TMF meta attribute `@type`.
func (p *parser) segment() string {
	if p.isSym("@") {
		p.pos++
		return "@" + p.name()
	}
	return p.name()
}

func (p *parser) scope() *Scope {
	s := &Scope{}
	if p.isSym("$") {
		p.pos++
	} else {
		s.Array = p.name()
	}
	p.expectSym("[")
	p.expectSym("?(")
	s.Expr = p.or(0)
	p.expectSym(")")
	p.expectSym("]")
	if t := p.peek(); t != nil {
		fail("unexpected text at %d", t.pos)
	}
	return s
}

func (p *parser) or(depth int) Node {
	items := []Node{p.and(depth)}
	for p.isSym("||") {
		p.pos++
		items = append(items, p.and(depth))
	}
	if len(items) == 1 {
		return items[0]
	}
	return &Or{Items: items}
}

func (p *parser) and(depth int) Node {
	items := []Node{p.unary(depth)}
	for p.isSym("&&") {
		p.pos++
		items = append(items, p.unary(depth))
	}
	if len(items) == 1 {
		return items[0]
	}
	return &And{Items: items}
}

func (p *parser) unary(depth int) Node {
	if depth > p.lim.MaxDepth {
		fail("nesting deeper than %d", p.lim.MaxDepth)
	}
	if p.isSym("!") {
		p.pos++
		return &Not{Item: p.unary(depth + 1)}
	}
	if p.isSym("(") {
		p.pos++
		e := p.or(depth + 1)
		p.expectSym(")")
		return e
	}
	return p.comparison()
}

var jsonPathOps = map[string]Op{"==": OpEq, "=": OpEq, "!=": OpNe, "<": OpLt, "<=": OpLte, ">": OpGt, ">=": OpGte, "=~": OpContains}

func (p *parser) comparison() *Cond {
	p.expectSym("@")
	if p.isSym(".") {
		p.pos++
	}
	path := []string{p.segment()}
	for p.isSym(".") {
		p.pos++
		path = append(path, p.segment())
	}
	opTok := p.peek()
	var op Op
	if opTok != nil && opTok.k == tSym {
		op = jsonPathOps[opTok.s]
	}
	if op == "" {
		fail("expected a comparison after @.%s at %d", strings.Join(path, "."), p.at())
	}
	p.pos++
	val := p.peek()
	if val == nil {
		fail("missing value at the end")
	}
	p.pos++
	p.conditions++
	if p.conditions > p.lim.MaxConditions {
		fail("more than %d conditions", p.lim.MaxConditions)
	}
	if op == OpContains {
		if val.k != tRe {
			fail("=~ takes /text/ or /text/i at %d", val.pos)
		}
		return &Cond{Path: path, Op: OpContains, Value: val.s, IgnoreCase: val.i}
	}
	var v any
	switch val.k {
	case tStr:
		v = val.s
	case tNum:
		v = val.n
	case tKw:
		switch val.s {
		case "null":
			v = nil
		default:
			v = val.s == "true"
		}
	default: // sym, name (a /…/ only tokenizes after =~)
		fail("expected a value at %d", val.pos)
	}
	if v == nil && op != OpEq && op != OpNe {
		fail("null compares with == or != only")
	}
	return &Cond{Path: path, Op: op, Value: v}
}

// Parse parses one `filter=` value (JSONPath subset) into a *Scope. Zero Limits fields take
// the DefaultLimits value. Errors are *Error.
func Parse(expr string, lim Limits) (n Node, err error) {
	defer guard(&err)
	return parseScope(expr, lim.orDefaults()), nil
}

func parseScope(expr string, lim Limits) *Scope {
	if len(expr) > lim.MaxLength {
		fail("longer than %d characters", lim.MaxLength)
	}
	p := &parser{toks: tokenize(expr), src: expr, lim: lim}
	return p.scope()
}

var attrOps = map[string]Op{"eq": OpEq, "ne": OpNe, "gt": OpGt, "gte": OpGte, "lt": OpLt, "lte": OpLte}

// isAttrPath reports whether key is `@?ident(.@?ident)*`.
func isAttrPath(key string) bool {
	for _, seg := range strings.Split(key, ".") {
		seg = strings.TrimPrefix(seg, "@")
		if seg == "" || !isLetter(seg[0]) {
			return false
		}
		for i := 1; i < len(seg); i++ {
			if !isLetter(seg[i]) && !isDigit(seg[i]) {
				return false
			}
		}
	}
	return true
}

// attributeConds reads one attribute-style key (already checked by isAttrPath): `state=raised`,
// `lastUpdate.gte=…`, `policy.name=Roaming`. Path and operator only; resolved by the caller.
func attributeConds(key string, values []string) (path []string, op Op, conds []*Cond) {
	path = strings.Split(key, ".")
	op = OpEq
	if len(path) > 1 {
		if o, ok := attrOps[path[len(path)-1]]; ok {
			op = o
			path = path[:len(path)-1]
		}
	}
	for _, v := range values {
		if v == "" {
			continue
		}
		conds = append(conds, &Cond{Path: path, Op: op, Value: v})
	}
	return path, op, conds
}

type sortKey struct {
	attr string
	desc bool
}

// parseSort reads `sort=-lastUpdate,name` (TMF630); `+name` and `name:desc` are accepted too.
func parseSort(raw []string) []sortKey {
	var keys []sortKey
	for _, r := range raw {
		for _, item := range strings.Split(r, ",") {
			item = strings.TrimSpace(item)
			if item == "" {
				continue
			}
			if c := strings.LastIndexByte(item, ':'); c > 0 {
				dir := strings.ToLower(item[c+1:])
				if dir == "asc" || dir == "desc" {
					keys = append(keys, sortKey{attr: item[:c], desc: dir == "desc"})
					continue
				}
			}
			if strings.HasPrefix(item, "-") {
				keys = append(keys, sortKey{attr: item[1:], desc: true})
				continue
			}
			keys = append(keys, sortKey{attr: strings.TrimPrefix(item, "+")})
		}
	}
	return keys
}
