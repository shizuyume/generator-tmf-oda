package when

import (
	"encoding/json"
	"math/big"
	"regexp"
	"strconv"
	"strings"
)

var number = regexp.MustCompile(`^-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?$`)

// measures are the values that have a number and its unit: money, and a quantity.
var measures = [][2]string{{"value", "unit"}, {"amount", "units"}}

// Number is an exact decimal, with the unit that money and quantities have. The zero value is 0.
type Number struct {
	n     *big.Int
	scale int
	// Unit is the currency or the unit of measure; empty for a plain number.
	Unit string
	kind int // 1 + the index in measures; 0 = a plain number
}

// NumberOf reads a number: one, a text that is one, money or a quantity. false: v is none.
func NumberOf(v any) (Number, bool) {
	switch x := v.(type) {
	case Number:
		return x, true
	case map[string]any:
		inner, unit, kind := measure(x)
		if _, deep := inner.(map[string]any); deep || inner == nil {
			return Number{}, false
		}
		d, ok := NumberOf(inner)
		d.Unit, d.kind = unit, kind
		return d, ok
	case string:
		return parseNumber(trim(x))
	}
	if text, ok := numeral(v); ok {
		return parseNumber(text)
	}
	return Number{}, false
}

// numeral is the text of a Go or JSON number.
func numeral(v any) (string, bool) {
	switch x := v.(type) {
	case json.Number:
		return x.String(), true
	case float64:
		return strconv.FormatFloat(x, 'g', -1, 64), true
	case int:
		return strconv.Itoa(x), true
	case int64:
		return strconv.FormatInt(x, 10), true
	case uint64:
		return strconv.FormatUint(x, 10), true
	}
	return "", false
}

func parseNumber(text string) (Number, bool) {
	if len(text) > 80 || !number.MatchString(text) {
		return Number{}, false
	}
	mantissa, exponent, _ := strings.Cut(strings.ToLower(text), "e")
	exp := 0
	if exponent != "" {
		var err error
		if exp, err = strconv.Atoi(exponent); err != nil || exp > 60 || exp < -60 {
			return Number{}, false
		}
	}
	whole, fraction, _ := strings.Cut(mantissa, ".")
	n, _ := new(big.Int).SetString(whole+fraction, 10)
	return tidy(n, len(fraction)-exp), true
}

var ten = big.NewInt(10)

func power(k int) *big.Int { return new(big.Int).Exp(ten, big.NewInt(int64(k)), nil) }

// tidy is n / 10^scale with a scale that is not negative and no zeros at the end.
func tidy(n *big.Int, scale int) Number {
	if scale < 0 {
		n, scale = new(big.Int).Mul(n, power(-scale)), 0
	}
	for scale > 0 {
		q, r := new(big.Int).QuoRem(n, ten, new(big.Int))
		if r.Sign() != 0 {
			break
		}
		n, scale = q, scale-1
	}
	return Number{n: n, scale: scale}
}

func (a Number) int() *big.Int {
	if a.n == nil {
		return new(big.Int)
	}
	return a.n
}

func align(a, b Number) (x, y *big.Int, scale int) {
	scale = max(a.scale, b.scale)
	return new(big.Int).Mul(a.int(), power(scale-a.scale)), new(big.Int).Mul(b.int(), power(scale-b.scale)), scale
}

// Compare is -1, 0 or 1. false: they have different units.
func (a Number) Compare(b Number) (int, bool) {
	x, y, _ := align(a, b)
	return x.Cmp(y), !mixed(a, b)
}

// Plus adds. false: they have different units.
func (a Number) Plus(b Number) (Number, bool) {
	x, y, scale := align(a, b)
	return tidy(x.Add(x, y), scale).in(a, b), !mixed(a, b)
}

// Minus takes away. false: they have different units.
func (a Number) Minus(b Number) (Number, bool) {
	x, y, scale := align(a, b)
	return tidy(x.Sub(x, y), scale).in(a, b), !mixed(a, b)
}

// Times multiplies: a price by a count is a price. false: both have a unit.
func (a Number) Times(b Number) (Number, bool) {
	return tidy(new(big.Int).Mul(a.int(), b.int()), a.scale+b.scale).in(a, b), a.Unit == "" || b.Unit == ""
}

// in is a with the unit and kind that a result of x and y has.
func (a Number) in(x, y Number) Number {
	a.Unit, a.kind = x.Unit, x.kind
	if a.Unit == "" {
		a.Unit = y.Unit
	}
	if a.kind == 0 {
		a.kind = y.kind
	}
	return a
}

// Plain is the number alone, without its unit.
func Plain(a Number) Number { return Number{n: a.n, scale: a.scale} }

// String is the number without an exponent and without zeros at the end.
func (a Number) String() string {
	digits := new(big.Int).Abs(a.int()).String()
	if pad := a.scale + 1 - len(digits); pad > 0 {
		digits = strings.Repeat("0", pad) + digits
	}
	cut := len(digits) - a.scale
	text := digits[:cut]
	if fraction := strings.TrimRight(digits[cut:], "0"); fraction != "" {
		text += "." + fraction
	}
	if a.int().Sign() < 0 {
		text = "-" + text
	}
	return text
}

// JSON is the number as the kind of value it was counted from: a number, money, or a quantity.
func (a Number) JSON() any {
	n := json.Number(a.String())
	if a.kind == 0 {
		return n
	}
	keys := measures[a.kind-1]
	out := map[string]any{keys[0]: n}
	if a.Unit != "" {
		out[keys[1]] = a.Unit
	}
	return out
}

// measure is the number in { value, unit } or { amount, units }, its unit, and which of the two it is.
func measure(m map[string]any) (inner any, unit string, kind int) {
	for i, keys := range measures {
		if n, ok := m[keys[0]]; ok {
			u, _ := m[keys[1]].(string)
			return n, u, i + 1
		}
	}
	return nil, "", 0
}

// mixed: two units cannot be compared or added; a plain number has none.
func mixed(all ...Number) bool {
	seen := ""
	for _, a := range all {
		if a.Unit == "" {
			continue
		}
		if seen != "" && seen != a.Unit {
			return true
		}
		seen = a.Unit
	}
	return false
}
