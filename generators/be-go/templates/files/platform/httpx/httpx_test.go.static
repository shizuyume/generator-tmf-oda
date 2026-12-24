package httpx

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func ctx(target, body, ct string) (*gin.Context, *httptest.ResponseRecorder) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, target, strings.NewReader(body))
	if ct != "" {
		c.Request.Header.Set("Content-Type", ct)
	}
	return c, w
}

func TestPaging(t *testing.T) {
	cfg := ListConfig{DefaultLimit: 20, MaxLimit: 100}
	c, _ := ctx("/x", "", "")
	if o, l, err := Paging(c, cfg); err != nil || o != 0 || l != 20 {
		t.Fatalf("defaults: %d %d %v", o, l, err)
	}
	for _, q := range []string{"offset=-1", "limit=0", "limit=101", "offset=a"} {
		c, _ := ctx("/x?"+q, "", "")
		if _, _, err := Paging(c, cfg); err == nil {
			t.Errorf("%s accepted", q)
		}
	}
}

func TestFieldsAndProject(t *testing.T) {
	c, _ := ctx("/x?fields=name,&fields=description", "", "")
	f := Fields(c)
	if strings.Join(f, ",") != "name,description" {
		t.Fatalf("fields = %v", f)
	}
	v, _ := Project(map[string]any{"id": "1", "href": "/h", "name": "n", "other": 1}, []string{"name", "nope"}, "id", "href")
	data, _ := json.Marshal(v)
	if string(data) != `{"href":"/h","id":"1","name":"n"}` {
		t.Fatalf("projection = %s", data)
	}
}

func TestWriteList(t *testing.T) {
	c, w := ctx("/x", "", "")
	WriteList(c, ListConfig{Partial206: true}, []int{1}, 5, 1, 0)
	if w.Code != 206 || w.Header().Get("X-Total-Count") != "5" || w.Header().Get("X-Result-Count") != "1" {
		t.Fatalf("code=%d headers=%v", w.Code, w.Header())
	}
}

func TestCleanInput(t *testing.T) {
	e := gin.New()
	e.Use(CleanInput())
	e.GET("/x/:id", func(c *gin.Context) { c.Status(200) })
	for path, want := range map[string]int{"/x/a?name=b%C3%A9": 200, "/x/a%00b": 400, "/x/%ff": 400, "/x/a?name=%00": 400, "/x/a?q=%ff%fe": 400} {
		w := httptest.NewRecorder()
		e.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != want {
			t.Errorf("%s: %d", path, w.Code)
		}
	}
}

func TestConditions(t *testing.T) {
	for h, want := range map[string][]int64{"": nil, "*": nil, `"7"`: {7}, `"7", "9"`: {7, 9}, `W/"7"`: {}, "7": {}, "nonsense": {}} {
		c, _ := ctx("/x", "", "")
		c.Request.Header.Set("If-Match", h)
		if got := IfMatch(c); (got == nil) != (want == nil) || !slices.Equal(got, want) {
			t.Errorf("%q: %v, want %v", h, got, want)
		}
	}
	for h, ok := range map[string]bool{"": true, "a-1": true, "a b": false, "é": false, strings.Repeat("k", 201): false} {
		c, _ := ctx("/x", "", "")
		c.Request.Header.Set("Idempotency-Key", h)
		if _, err := IdempotencyKey(c); ok != (err == nil) {
			t.Errorf("%.20q: %v", h, err)
		}
	}
}

func TestReadObject(t *testing.T) {
	c, _ := ctx("/x", `{"a":1}`, "application/merge-patch+json; charset=utf-8")
	if o, err := ReadObject(c); err != nil || o["a"] == nil {
		t.Fatalf("merge-patch: %v", err)
	}
	c, _ = ctx("/x", `[]`, "application/json-patch+json")
	if _, err := ReadObject(c); err == nil || !IsJSONPatch(c) {
		t.Fatal("json-patch must be 415")
	}
	c, _ = ctx("/x", `{"a":1}`, "")
	if _, err := ReadObject(c); err == nil {
		t.Fatal("body without a Content-Type accepted")
	}
	c, _ = ctx("/x", `[]`, "application/json")
	if _, err := ReadObject(c); err == nil {
		t.Fatal("array body accepted")
	}
}
