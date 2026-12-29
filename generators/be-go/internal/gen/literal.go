package gen

import (
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

// Literal writes a value of package pkg as Go source: structs with the fields that say something,
// lists, maps in the order of their keys, and what JSON knows.
func Literal(v any, pkg string) string {
	var b strings.Builder
	printed(&b, reflect.ValueOf(v), pkg, true)
	return b.String()
}

func printed(b *strings.Builder, v reflect.Value, pkg string, typed bool) {
	if !v.IsValid() {
		b.WriteString("nil")
		return
	}
	if n, ok := v.Interface().(json.Number); ok {
		fmt.Fprintf(b, "json.Number(%q)", n.String())
		return
	}
	switch v.Kind() {
	case reflect.Interface:
		printed(b, v.Elem(), pkg, true)
	case reflect.Pointer:
		if v.IsNil() {
			b.WriteString("nil")
			return
		}
		if typed || v.Elem().Kind() != reflect.Struct {
			b.WriteString("&")
		}
		printed(b, v.Elem(), pkg, typed)
	case reflect.Struct:
		printedStruct(b, v, pkg, typed)
	case reflect.Slice:
		printedList(b, v, pkg, typed)
	case reflect.Map:
		printedMap(b, v, pkg, typed)
	case reflect.String:
		b.WriteString(strconv.Quote(v.String()))
	default:
		fmt.Fprint(b, v.Interface())
	}
}

// typeName is how a type is written outside of its package.
func typeName(t reflect.Type, pkg string) string {
	switch t.Kind() {
	case reflect.Slice:
		return "[]" + typeName(t.Elem(), pkg)
	case reflect.Map:
		return "map[" + typeName(t.Key(), pkg) + "]" + typeName(t.Elem(), pkg)
	case reflect.Pointer:
		return "*" + typeName(t.Elem(), pkg)
	case reflect.Interface:
		return "any"
	case reflect.Struct:
		return pkg + "." + t.Name()
	}
	return t.String()
}

func printedStruct(b *strings.Builder, v reflect.Value, pkg string, typed bool) {
	if typed {
		b.WriteString(typeName(v.Type(), pkg))
	}
	b.WriteString("{")
	first := true
	for i := range v.NumField() {
		if v.Field(i).IsZero() {
			continue
		}
		if !first {
			b.WriteString(", ")
		}
		first = false
		b.WriteString(v.Type().Field(i).Name + ": ")
		printed(b, v.Field(i), pkg, true)
	}
	b.WriteString("}")
}

func printedList(b *strings.Builder, v reflect.Value, pkg string, typed bool) {
	if v.IsNil() {
		b.WriteString("nil")
		return
	}
	if typed {
		b.WriteString(typeName(v.Type(), pkg))
	}
	b.WriteString("{")
	many := v.Type().Elem().Kind() == reflect.Struct || v.Type().Elem().Kind() == reflect.Pointer
	for i := range v.Len() {
		if many {
			b.WriteString("\n")
		} else if i > 0 {
			b.WriteString(", ")
		}
		printed(b, v.Index(i), pkg, v.Type().Elem().Kind() == reflect.Interface)
		if many {
			b.WriteString(",")
		}
	}
	if many && v.Len() > 0 {
		b.WriteString("\n")
	}
	b.WriteString("}")
}

func printedMap(b *strings.Builder, v reflect.Value, pkg string, typed bool) {
	if v.IsNil() {
		b.WriteString("nil")
		return
	}
	if typed {
		b.WriteString(typeName(v.Type(), pkg))
	}
	b.WriteString("{")
	keys := v.MapKeys()
	slices.SortFunc(keys, func(x, y reflect.Value) int { return strings.Compare(x.String(), y.String()) })
	for i, k := range keys {
		if i > 0 {
			b.WriteString(", ")
		}
		b.WriteString(strconv.Quote(k.String()) + ": ")
		printed(b, v.MapIndex(k), pkg, v.Type().Elem().Kind() == reflect.Interface || v.Type().Elem().Kind() == reflect.Pointer)
	}
	b.WriteString("}")
}
