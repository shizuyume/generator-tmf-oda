//go:build integration

package app

import (
	"context"
	"encoding/json"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"testing"

	"github.com/gin-gonic/gin"

	"example.com/golden/parts/internal/platform/auth"
	"example.com/golden/parts/internal/platform/entry"
)

// What GET /capabilities tells (02-daftar-kemampuan.md, 3.8): the list of the component, with only the actions
// the caller may do, and the records, events and searches of what they may read; with an ETag of that, and 304
// for whoever has it already.

// told is what a component says it can do, by kind and name.
type told struct {
	Component string
	Resources map[string]struct{ Path string }
	Events    map[string]struct{ Resource string }
	Actions   map[string]struct{ Permission string }
	Queries   map[string]struct{ Resource, Permission string }
}

// capabilitiesAs asks for the list with the headers given: name, value, name, value, …
func capabilitiesAs(e *gin.Engine, header ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodGet, partsAPI+"/capabilities", nil)
	for i := 0; i+1 < len(header); i += 2 {
		r.Header.Add(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	e.ServeHTTP(w, r)
	return w
}

func toldIn(t *testing.T, w *httptest.ResponseRecorder) told {
	t.Helper()
	var out told
	if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &out) != nil || out.Component != "parts" {
		t.Fatalf("GET /capabilities: %d %.300s", w.Code, w.Body)
	}
	return out
}

// personWith is the proof of somebody another process of the application has identified, who may do what may
// names and nothing else.
func personWith(t *testing.T, may ...string) string {
	t.Helper()
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	p := &auth.Principal{Subject: "usr-shelves", Permissions: may}
	if err := entry.Sign(r.WithContext(auth.NewContext(context.Background(), p)), entry.Config{Application: application, Secret: os.Getenv("ENTRY_SECRET")}); err != nil {
		t.Fatal(err)
	}
	return r.Header.Get("Authorization")
}

// The same component tells everything to whoever may do everything, less to whoever may do less, and nothing
// to nobody.
func TestCapabilitiesForTheCaller(t *testing.T) {
	e := stack(t, map[string]string{"RATE_LIMIT_RPS": "0"})
	if w := capabilitiesAs(e); w.Code != http.StatusUnauthorized {
		t.Fatalf("nobody: %d %s", w.Code, w.Body)
	}
	first := capabilitiesAs(e, "X-API-Key", testKey) // the role api-key may do everything here
	all, tag := toldIn(t, first), first.Header().Get("ETag")
	if len(all.Actions) < 8 || len(all.Queries) < 4 || len(all.Events) < 10 || tag == "" {
		t.Fatalf("not all of it: %d actions, %d searches, %d events, ETag %q", len(all.Actions), len(all.Queries), len(all.Events), tag)
	}
	if again := capabilitiesAs(e, "X-API-Key", testKey, "If-None-Match", tag); again.Code != http.StatusNotModified || again.Body.Len() != 0 {
		t.Errorf("whoever has it already: %d %q", again.Code, again.Body)
	}

	// somebody at the shelves: may see them, look for them, book and release, and nothing of orders or bills
	may := []string{"parts:shelf:read", "parts:shelf:list", "parts:booking:create", "parts:booking:release"}
	proof := personWith(t, may...)
	fewer := capabilitiesAs(e, "Authorization", proof, "If-None-Match", tag) // the tag of what somebody else is told
	some := toldIn(t, fewer)
	actions := slices.Sorted(maps.Keys(some.Actions))
	if want := []string{"parts.shelf.book", "parts.shelf.release"}; !slices.Equal(actions, want) {
		t.Errorf("actions: %v, want %v", actions, want)
	}
	for name, a := range all.Actions {
		if _, shown := some.Actions[name]; shown != slices.Contains(may, a.Permission) {
			t.Errorf("%s (%s) shown: %t", name, a.Permission, shown)
		}
	}
	if resources := slices.Sorted(maps.Keys(some.Resources)); !slices.Equal(resources, []string{"shelf"}) {
		t.Errorf("records: %v", resources)
	}
	if queries := slices.Sorted(maps.Keys(some.Queries)); !slices.Equal(queries, []string{"parts.shelf.find"}) {
		t.Errorf("searches: %v", queries)
	}
	for name, ev := range all.Events {
		if _, shown := some.Events[name]; shown != (ev.Resource == "shelf") {
			t.Errorf("event %s shown: %t", name, shown)
		}
	}
	mine := fewer.Header().Get("ETag")
	if mine == "" || mine == tag {
		t.Errorf("ETag %q, that of everything %q", mine, tag)
	}
	if again := capabilitiesAs(e, "Authorization", proof, "If-None-Match", mine); again.Code != http.StatusNotModified {
		t.Errorf("the same caller with its own tag: %d", again.Code)
	}

	// somebody who may do nothing here is known, and told what the component is, but nothing it can do
	nothing := toldIn(t, capabilitiesAs(e, "Authorization", personWith(t)))
	if len(nothing.Resources)+len(nothing.Events)+len(nothing.Actions)+len(nothing.Queries) != 0 {
		t.Errorf("whoever may do nothing: %+v", nothing)
	}
}
