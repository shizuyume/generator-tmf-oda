package capability

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"slices"
	"testing"
)

// served is what GET /capabilities answers a caller who may do what may names ("*": everything),
// with the headers given: name, value, name, value, …
func served(t *testing.T, l *List, may []string, header ...string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(http.MethodGet, l.BasePath+"/capabilities", nil)
	for i := 0; i+1 < len(header); i += 2 {
		r.Header.Add(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	if err := l.Serve(w, r, func(p string) bool { return slices.Contains(may, "*") || slices.Contains(may, p) }); err != nil {
		t.Fatal(err)
	}
	return w
}

// What a caller is told is a list, and only what they may do and read is in it.
func TestServeForTheCaller(t *testing.T) {
	lists, _ := shared(t)
	l := lists["stock"]
	all, err := members(l.Raw())
	if err != nil {
		t.Fatal(err)
	}
	none := map[string][]string{"resources": {}, "events": {}, "actions": {}, "queries": {}}
	for _, c := range []struct {
		who  string
		may  []string
		want map[string][]string
	}{
		{"whoever may do everything", []string{"*"}, all},
		{"whoever may read stocks, look for them, and release what was reserved",
			[]string{"stock:productStock:read", "stock:productStock:list", "stock:reserveProductStock:release"},
			map[string][]string{"resources": {"productStock"}, "actions": {"stock.productStock.release"}, "queries": {"stock.productStock.find"},
				"events": {"stock.productStock.created", "stock.productStock.changed", "stock.productStock.stateChanged", "stock.productStock.deleted"}}},
		{"whoever may look for reservations without reading them", []string{"stock:reserveProductStock:list"}, none},
		{"whoever may reserve and nothing else", []string{"stock:reserveProductStock:create"},
			map[string][]string{"resources": {}, "events": {}, "actions": {"stock.productStock.reserve"}, "queries": {}}},
		{"whoever may do nothing here", nil, none},
		{"whoever may do everything elsewhere", []string{"order:productOrder:read", "order:productOrder:list", "stocks:productStock:read"}, none},
	} {
		w := served(t, l, c.may)
		if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "application/json; charset=utf-8" {
			t.Fatalf("%s: %d %q", c.who, w.Code, w.Header().Get("Content-Type"))
		}
		got, err := Parse(w.Body.Bytes())
		if err != nil || got.Component != "stock" || got.BasePath != l.BasePath || got.Revision != l.Revision {
			t.Errorf("%s: what is left is no list of stock: %v", c.who, err)
			continue
		}
		if have, err := members(w.Body.Bytes()); err != nil || !reflect.DeepEqual(have, c.want) {
			t.Errorf("%s:\n have %v\n want %v", c.who, have, c.want)
		}
		if !json.Valid(w.Body.Bytes()) || bytes.ContainsAny(w.Body.Bytes(), "\n\t") {
			t.Errorf("%s: not compact JSON", c.who)
		}
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, l.Raw()); err != nil {
		t.Fatal(err)
	}
	if w := served(t, l, []string{"*"}); w.Body.String() != compact.String() {
		t.Error("whoever may do everything is told something else than the list")
	}
}

// The ETag is that of what the caller is told, and whoever has it already gets 304 without it.
func TestServeTag(t *testing.T) {
	lists, _ := shared(t)
	l := lists["stock"]
	some := []string{"stock:productStock:read", "stock:productStock:list"}
	first := served(t, l, some)
	tag := first.Header().Get("ETag")
	if !regexp.MustCompile(`^"[0-9a-f]{16}"$`).MatchString(tag) || tag != Tag(first.Body.Bytes()) {
		t.Fatalf("ETag %q", tag)
	}
	if first.Header().Get("Cache-Control") != "private, no-cache" {
		t.Errorf("Cache-Control %q: what one caller is told is not for others", first.Header().Get("Cache-Control"))
	}
	if again := served(t, l, some); again.Header().Get("ETag") != tag || again.Body.String() != first.Body.String() {
		t.Error("the same caller is told something else the second time")
	}
	everything := served(t, l, []string{"*"}).Header().Get("ETag")
	if everything == tag {
		t.Error("two lists have one tag")
	}
	for _, c := range []struct {
		what   string
		header []string
		want   int
	}{
		{"the same tag", []string{"If-None-Match", tag}, http.StatusNotModified},
		{"the same tag, weak", []string{"If-None-Match", "W/" + tag}, http.StatusNotModified},
		{"one of several", []string{"If-None-Match", `"0000000000000000", ` + tag}, http.StatusNotModified},
		{"one of several lines", []string{"If-None-Match", `"0000000000000000"`, "If-None-Match", tag}, http.StatusNotModified},
		{"any", []string{"If-None-Match", "*"}, http.StatusNotModified},
		{"another tag", []string{"If-None-Match", `"0000000000000000"`}, http.StatusOK},
		{"the tag of what somebody else is told", []string{"If-None-Match", everything}, http.StatusOK},
		{"the tag without its quotes", []string{"If-None-Match", tag[1 : len(tag)-1]}, http.StatusOK},
		{"none", nil, http.StatusOK},
	} {
		w := served(t, l, some, c.header...)
		if w.Code != c.want || w.Header().Get("ETag") != tag {
			t.Errorf("%s: %d, ETag %q", c.what, w.Code, w.Header().Get("ETag"))
			continue
		}
		if c.want == http.StatusNotModified && (w.Body.Len() != 0 || w.Header().Get("Content-Type") != "" || w.Header().Get("Cache-Control") == "") {
			t.Errorf("%s: 304 with %q, Content-Type %q, Cache-Control %q", c.what, w.Body, w.Header().Get("Content-Type"), w.Header().Get("Cache-Control"))
		}
		if c.want == http.StatusOK && w.Body.String() != first.Body.String() {
			t.Errorf("%s: another list", c.what)
		}
	}
}

// A list that cannot be read says so before anything is written, so that the error can be answered.
func TestServeWritesNothingWhenItFails(t *testing.T) {
	w := httptest.NewRecorder()
	err := (&List{Component: "x", raw: []byte(`[]`)}).Serve(w, httptest.NewRequest(http.MethodGet, "/x/capabilities", nil), func(string) bool { return true })
	if err == nil || w.Body.Len() != 0 || len(w.Header()) != 0 {
		t.Errorf("%v: %d %q %v", err, w.Code, w.Body, w.Header())
	}
}
