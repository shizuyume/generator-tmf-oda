// Package naming turns IR names (PascalCase classes, camelCase columns, wire names
// such as "@type") into Go identifiers and package names.
package naming

import (
	"go/token"
	"strings"
	"unicode"
)

// initialisms are upper-cased as a whole word, following Go style (ID, URL).
var initialisms = map[string]bool{
	"id": true, "url": true, "uri": true, "api": true, "http": true, "json": true,
	"uuid": true, "sql": true, "ip": true, "tmf": true,
}

// Words splits camelCase, PascalCase, snake_case, kebab-case and "@type" style
// names into lower-case words. "refId" → [ref id], "HTTPServer" → [http server].
func Words(s string) []string {
	var words []string
	var cur []rune
	flush := func() {
		if len(cur) > 0 {
			words = append(words, strings.ToLower(string(cur)))
			cur = cur[:0]
		}
	}
	rs := []rune(s)
	for i, r := range rs {
		switch {
		case !unicode.IsLetter(r) && !unicode.IsDigit(r):
			flush()
		case unicode.IsUpper(r):
			prevLower := i > 0 && (unicode.IsLower(rs[i-1]) || unicode.IsDigit(rs[i-1]))
			nextLower := i+1 < len(rs) && unicode.IsLower(rs[i+1])
			prevUpper := i > 0 && unicode.IsUpper(rs[i-1])
			if prevLower || (prevUpper && nextLower) {
				flush()
			}
			cur = append(cur, r)
		default:
			cur = append(cur, r)
		}
	}
	flush()
	return words
}

// Exported returns an exported Go identifier: "refId" → "RefID", "@type" → "AtType".
// A leading "@" becomes the word "at" so wire names stay distinguishable.
func Exported(s string) string {
	prefix := ""
	if strings.HasPrefix(s, "@") {
		prefix = "At"
	}
	var b strings.Builder
	b.WriteString(prefix)
	for _, w := range Words(s) {
		if initialisms[w] {
			b.WriteString(strings.ToUpper(w))
			continue
		}
		b.WriteString(strings.ToUpper(w[:1]) + w[1:])
	}
	out := b.String()
	if out == "" {
		return "X"
	}
	if unicode.IsDigit(rune(out[0])) {
		out = "X" + out
	}
	return out
}

// Unexported returns an unexported Go identifier that is not a keyword.
func Unexported(s string) string {
	e := Exported(s)
	words := Words(e)
	if len(words) == 0 {
		return "x"
	}
	first := words[0]
	var out string
	if initialisms[first] {
		out = first + e[len(first):]
	} else {
		out = strings.ToLower(e[:1]) + e[1:]
	}
	if token.IsKeyword(out) || predeclared[out] {
		out += "_"
	}
	return out
}

// Snake returns snake_case: "PartyRevSharingAlgorithm" → "party_rev_sharing_algorithm".
func Snake(s string) string { return strings.Join(Words(s), "_") }

// Kebab returns kebab-case.
func Kebab(s string) string { return strings.Join(Words(s), "-") }

// reservedPackages are package names a generated resource package must not take,
// because the generated service already owns them or they shadow common imports.
var reservedPackages = map[string]bool{
	"app": true, "platform": true, "internal": true, "cmd": true, "migrations": true,
	"api": true, "main": true, "test": true, "testdata": true,
	"context": true, "errors": true, "time": true, "http": true, "json": true, "sql": true,
	"gin": true, "gorm": true, "config": true, "filter": true, "event": true, "hub": true,
	"listener": true, "outbox": true,
	// next to the resource packages in component.go
	"apperr": true, "auth": true, "resources": true, "runtime": true, "webhook": true,
}

// Package returns a Go package name for a resource: lower-case letters and digits
// only. A name that collides with a reserved one gets a "res" suffix, the same idea
// as tmfgen's moduleNaming (src/emit/moduleNaming.mjs) applied to Go namespaces.
func Package(s string) string {
	p := strings.Join(Words(s), "")
	if p == "" {
		return "res"
	}
	if unicode.IsDigit(rune(p[0])) {
		p = "r" + p
	}
	if reservedPackages[p] || token.IsKeyword(p) || predeclared[p] {
		p += "res"
	}
	return p
}

var predeclared = map[string]bool{
	"any": true, "bool": true, "byte": true, "comparable": true, "error": true, "false": true,
	"float32": true, "float64": true, "int": true, "int64": true, "iota": true, "len": true,
	"make": true, "new": true, "nil": true, "string": true, "true": true, "uint": true,
	"append": true, "cap": true, "close": true, "copy": true, "delete": true, "panic": true,
	"print": true, "recover": true, "max": true, "min": true, "clear": true,
}
