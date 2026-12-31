//go:build integration

package flow

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"example.com/svc/internal/platform/auth"
	"example.com/svc/internal/platform/entry"
	"example.com/svc/internal/platform/flow/rules"
	"example.com/svc/internal/platform/httpx"
	"example.com/svc/internal/platform/runtime"
)

// caller is somebody who asks, with the rights they have.
type caller struct {
	id, name string
	roles    []string
	rights   []string
}

var (
	admin   = caller{"usr-admin", "Admin", nil, []string{"*"}}
	seller  = caller{"usr-sari", "Sari", []string{"seller"}, []string{"box:thing:read"}} // may see things, not processes
	starter = caller{"usr-budi", "Budi", nil, []string{"flow:run:start", "box:thing:read"}}
	decider = caller{"usr-boss", "Bos", []string{"boss"}, nil}
)

type byHeader struct{}

func (byHeader) Verify(r *http.Request) (*auth.Principal, error) {
	var c struct {
		ID, Name      string
		Roles, Rights []string
	}
	if json.Unmarshal([]byte(r.Header.Get("X-Test")), &c) != nil {
		return nil, auth.ErrUnauthenticated
	}
	return &auth.Principal{Subject: c.ID, Permissions: c.Rights, Claims: map[string]any{entry.NameClaim: c.Name, entry.RolesClaim: c.Roles}}, nil
}

type server struct {
	*world
	http.Handler
}

func (w *world) serves() *server {
	gin.SetMode(gin.ReleaseMode)
	e := gin.New()
	w.Engine.Register(e.Group("/api/flow/v1", auth.Middleware(byHeader{}, func(c *gin.Context, status int, message string) {
		c.AbortWithStatusJSON(status, object{"message": message})
	})),
		runtime.Deps{DB: w.DB, RBAC: auth.OwnPermissions(), List: httpx.ListConfig{DefaultLimit: 20, MaxLimit: 100}})
	return &server{w, e}
}

type got struct {
	status int
	header http.Header
	body   string
}

func (g got) json(t *testing.T) object {
	t.Helper()
	var out object
	if err := json.Unmarshal([]byte(g.body), &out); err != nil {
		t.Fatalf("%d %s", g.status, g.body)
	}
	return out
}

func (g got) list(t *testing.T) []object {
	t.Helper()
	var out []object
	if err := json.Unmarshal([]byte(g.body), &out); err != nil {
		t.Fatalf("%d %s", g.status, g.body)
	}
	return out
}

func (s *server) asks(who caller, method, path string, body any, header ...string) got {
	s.t.Helper()
	var content bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&content).Encode(body)
	}
	r := httptest.NewRequest(method, "/api/flow/v1"+path, &content)
	r.Header.Set("Content-Type", "application/json")
	as, _ := json.Marshal(object{"ID": who.id, "Name": who.name, "Roles": who.roles, "Rights": who.rights})
	r.Header.Set("X-Test", string(as))
	for i := 0; i < len(header); i += 2 {
		r.Header.Set(header[i], header[i+1])
	}
	rec := httptest.NewRecorder()
	s.ServeHTTP(rec, r)
	return got{rec.Code, rec.Header(), rec.Body.String()}
}

func (s *server) refuses(status int, problem string, who caller, method, path string, body any, header ...string) object {
	s.t.Helper()
	g := s.asks(who, method, path, body, header...)
	if g.status != status || problem != "" && g.json(s.t)["problem"] != problem {
		s.t.Errorf("%s %s: %d %s, want %d %s", method, path, g.status, g.body, status, problem)
	}
	if g.body == "" {
		return nil
	}
	return g.json(s.t)
}

// 21: whoever may see a record sees where its process is, and nothing more; nobody else sees that there is one.
func TestSummary(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5).has("t-2", 5)
	w.box.hidden["t-2"] = []string{seller.id} // of another place
	w.begins("t-1", object{"price": object{"value": 5, "unit": "IDR"}, "secret": "rahasia"}).begins("t-2", nil).work()
	s := w.serves()
	g := s.asks(seller, "GET", "/run?about=box.thing/t-1", nil)
	list := g.list(t)
	if g.status != http.StatusOK || len(list) != 1 {
		t.Fatalf("%d %s", g.status, g.body)
	}
	allowed := regexp.MustCompile(`^(number|flow|flow\.(id|title)|status|now|now\.(title|state|waits|waits\.(kind|title|due))|startedAt|changedAt|endedAt|ended|ended\.(as|title))$`)
	for _, path := range pathsOf(list[0], "") {
		if !allowed.MatchString(path) {
			t.Errorf("the summary has %s", path)
		}
	}
	for _, secret := range []string{"Benda", "Rina", "usr-", "rahasia", "boss", "t-1", `"value"`} {
		if strings.Contains(g.body, secret) {
			t.Errorf("the summary says %q: %s", secret, g.body)
		}
	}
	now := list[0]["now"].([]any)[0].(object)
	if now["title"] != "Persetujuan" || now["waits"].(object)["kind"] != "person" || now["waits"].(object)["due"] == nil {
		t.Errorf("%v", now)
	}
	hidden, gone := s.asks(seller, "GET", "/run?about=box.thing/t-2", nil), s.asks(seller, "GET", "/run?about=box.thing/t-9", nil)
	if hidden.status != http.StatusNotFound || hidden.body != gone.body || gone.status != http.StatusNotFound {
		t.Errorf("one can tell what one may not see from what is not there: %d %s, %d %s", hidden.status, hidden.body, gone.status, gone.body)
	}
	s.refuses(http.StatusForbidden, "", seller, "GET", "/run", nil)
	s.refuses(http.StatusForbidden, "", seller, "GET", "/run/"+w.runs()[0].run.ID, nil)
	w.box.down = true
	if body := s.refuses(http.StatusServiceUnavailable, "component-down", caller{id: "usr-new", rights: seller.rights}, "GET", "/run?about=box.thing/t-1", nil); body["component"] != "box" {
		t.Errorf("%v", body)
	}
}

// pathsOf are the names of everything in a value.
func pathsOf(v any, at string) []string {
	var out []string
	switch x := v.(type) {
	case object:
		for k, y := range x {
			p := strings.TrimPrefix(at+"."+k, ".")
			out = append(append(out, p), pathsOf(y, p)...)
		}
	case []any:
		for _, y := range x {
			out = append(out, pathsOf(y, at)...)
		}
	}
	return out
}

// 22: nobody has the application do something to a record they may not see.
func TestStartNeedsReading(t *testing.T) {
	manual := flow("mulai", object{"manual": object{"ask": []any{object{"name": "thing", "type": "reference", "to": "box.thing", "title": "Benda", "required": true}, object{"name": "count", "type": "integer", "min": 1}}}, "key": "start.thing.id"},
		object{"id": "wait", "type": "wait", "for": "1h", "next": "a"}, act("a", "take", "done", object{"input": object{"record": object{"from": "start.thing"}}}), clone(done))
	w := play(t, manual, threeTakes())
	w.box.has("t-1", 5).has("t-2", 5).hidden["t-2"] = []string{starter.id}
	s := w.serves()
	start := func(id string) object { return object{"flow": "mulai", "start": object{"thing": object{"id": id}}} }
	s.refuses(http.StatusForbidden, "", seller, "POST", "/run", start("t-1"))
	body := s.refuses(http.StatusUnprocessableEntity, "input", starter, "POST", "/run", start("t-2"))
	if e := body["errors"].([]any)[0].(object); e["code"] != "reference" || e["path"] != "start.thing" {
		t.Errorf("%v", body)
	}
	s.refuses(http.StatusNotFound, "", starter, "POST", "/run", object{"flow": "tiga", "about": "box.thing/t-2"})
	s.refuses(http.StatusBadRequest, "input", starter, "POST", "/run", object{"flow": "mulai", "start": object{"count": 0}})
	if n := len(w.runs()); n != 0 {
		t.Fatalf("%d processes", n)
	}
	first := s.asks(starter, "POST", "/run", start("t-1"), "Idempotency-Key", "k-1")
	if first.status != http.StatusCreated || first.json(t)["id"] != nil || first.json(t)["number"] == nil {
		t.Fatalf("%d %s", first.status, first.body)
	}
	if again := s.asks(starter, "POST", "/run", start("t-1"), "Idempotency-Key", "k-1"); again.body != first.body || len(w.runs()) != 1 {
		t.Errorf("sent twice: %s", again.body)
	}
	s.refuses(http.StatusUnprocessableEntity, "", starter, "POST", "/run", start("t-9"), "Idempotency-Key", "k-1")
	if body := s.refuses(http.StatusConflict, "running", starter, "POST", "/run", start("t-1")); body["errors"].([]any)[0].(object)["params"].(object)["number"] == nil {
		t.Errorf("%v", body)
	}
	if by := w.only().by; by.Kind != "manual" || by.Who["name"] != "Budi" {
		t.Errorf("%+v", by)
	}
	about := s.asks(starter, "POST", "/run", object{"flow": "tiga", "about": "box.thing/t-1"})
	if about.status != http.StatusCreated {
		t.Errorf("%d %s", about.status, about.body)
	}
	if list := s.asks(starter, "GET", "/flow?start=manual", nil).list(t); len(list) != 1 || list[0]["runs"] != nil || list[0]["start"].(object)["ask"].([]any)[0].(object)["title"] != "Benda" || list[0]["start"].(object)["about"] != "box.thing" {
		t.Errorf("%v", list)
	}
}

func TestTasksOfSomebody(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", object{"price": object{"value": 5, "unit": "IDR"}, "line": []any{object{"sku": "A", "count": 2}}}).work()
	s := w.serves()
	if list := s.asks(seller, "GET", "/task?mine=true", nil).list(t); len(list) != 0 {
		t.Errorf("%v", list)
	}
	list := s.asks(decider, "GET", "/task?mine=true&status=open", nil).list(t)
	if len(list) != 1 || list[0]["may"] != true || list[0]["submitted"].(object)["by"].(object)["name"] != "Rina" {
		t.Fatalf("%v", list)
	}
	if answers, _ := json.Marshal(list[0]["outcomes"]); string(answers) != `[{"id":"yes","note":"optional","title":"Setujui"},{"id":"no","note":"required","title":"Tolak"}]` {
		t.Errorf("in a list the answers are there without what follows: %s", answers)
	}
	path := "/task/" + list[0]["id"].(string)
	s.refuses(http.StatusNotFound, "", seller, "GET", path, nil)
	s.refuses(http.StatusNotFound, "", seller, "POST", path+"/decide", object{"outcome": "yes"})
	one := s.asks(decider, "GET", path, nil)
	task := one.json(t)
	show, _ := json.Marshal(task["show"])
	if string(show) != `[{"title":"Harga","type":"money","value":{"unit":"IDR","value":5}},{"more":0,"title":"Isi","type":"list","value":[[{"title":"Kode","type":"text","value":"A"}]]}]` {
		t.Errorf("%s", show)
	}
	then, _ := json.Marshal(task["outcomes"].([]any)[1].(object)["then"])
	if string(then) != `[{"kind":"undo","title":"Taruh lagi"},{"as":"stopped","kind":"end","title":"Tidak jadi"}]` {
		t.Errorf("%s", then)
	}
	if task["overdue"].(object)["then"] == nil || one.header.Get("ETag") == "" {
		t.Errorf("%v %v", task["overdue"], one.header)
	}
	if g := s.asks(decider, "GET", path, nil, "If-None-Match", one.header.Get("ETag")); g.status != http.StatusNotModified {
		t.Errorf("%d", g.status)
	}
	s.refuses(http.StatusPreconditionFailed, "changed", decider, "POST", path+"/decide", object{"outcome": "yes"}, "If-Match", `"99"`)
	s.refuses(http.StatusBadRequest, "note", decider, "POST", path+"/decide", object{"outcome": "no"})
	said := s.asks(decider, "POST", path+"/decide", object{"outcome": "no", "note": "Terlalu mahal"}, "If-Match", one.header.Get("ETag"))
	if d := said.json(t)["decided"].(object); said.status != http.StatusOK || d["title"] != "Tolak" || d["note"] != "Terlalu mahal" || d["by"].(object)["name"] != "Bos" {
		t.Errorf("%d %s", said.status, said.body)
	}
	body := s.refuses(http.StatusConflict, "decided", decider, "POST", path+"/decide", object{"outcome": "yes"})
	if by := body["errors"].([]any)[0].(object)["params"].(object)["by"].(object); by["name"] != "Bos" {
		t.Errorf("%v", body)
	}
	if list := s.asks(decider, "GET", "/task?mine=true&status=decided", nil).list(t); len(list) != 1 {
		t.Errorf("%v", list)
	}
}

// Whoever stands in for somebody has the tasks they may answer, not that one's own work.
func TestTasksOfASubstitute(t *testing.T) {
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", nil).work()
	w.People = directory{"boss": {rina, boss}}
	s := w.serves()
	away := func(person string) {
		t.Helper()
		if err := w.DB.Exec(`DELETE FROM "flow_absence"`).Error; err != nil {
			t.Fatal(err)
		}
		if err := w.DB.Exec(`INSERT INTO "flow_absence" ("id", "person", "person_name", "roles", "substitute", "from_at", "until_at") VALUES (gen_random_uuid(), ?, 'X', '{boss}', 'usr-budi', now() - interval '1 hour', now() + interval '1 hour')`, person).Error; err != nil {
			t.Fatal(err)
		}
	}
	away("usr-rina") // she made the thing
	if list := s.asks(starter, "GET", "/task?mine=true", nil).list(t); len(list) != 0 {
		t.Errorf("nothing here waits for them: %v", list)
	}
	away("usr-boss")
	if list := s.asks(starter, "GET", "/task?mine=true", nil).list(t); len(list) != 1 || list[0]["may"] != true || list[0]["insteadOf"].(object)["id"] != "usr-boss" {
		t.Errorf("%v", list)
	}
}

func TestHandlingOfProcesses(t *testing.T) {
	w := play(t, flow("tangani", onCreated, act("a", "take", "b"), act("b", "note", "done", object{"input": object{"record": object{"from": "steps.a.record"}}}), clone(done)))
	w.box.has("t-1", 5)
	w.box.how = func(_ *http.Request, action string) string { return "busy" }
	w.begins("t-1", nil).work()
	w.later(2 * time.Hour).work()
	s := w.serves()
	run := "/run/" + w.only().run.ID
	full := s.asks(admin, "GET", run, nil)
	body := full.json(t)
	if a := body["attention"].(object); a["code"] != "no-answer" || a["params"].(object)["component"] != "Kotak" || fmt.Sprint(body["may"]) != "[retry skip cancel]" {
		t.Fatalf("%s", full.body)
	}
	if list := s.asks(admin, "GET", "/run?mine=true&status=attention", nil).list(t); len(list) != 1 {
		t.Errorf("%v", list)
	}
	s.refuses(http.StatusForbidden, "", decider, "POST", run+"/retry", object{})
	s.refuses(http.StatusBadRequest, "reason", admin, "POST", run+"/skip", object{"step": "a"})
	missing := s.refuses(http.StatusConflict, "needs-output", admin, "POST", run+"/skip", object{"step": "a", "reason": "sudah"})
	if e, _ := json.Marshal(missing["errors"]); string(e) != `[{"code":"required","message":"required","params":{"title":"Benda","to":["box.thing"],"type":"record"},"path":"output.record"}]` {
		t.Errorf("which record it is, and what kind: %s", e)
	}
	s.refuses(http.StatusConflict, "status", admin, "POST", run+"/retry", object{"step": "b"})
	w.box.how = nil
	if g := s.asks(admin, "POST", run+"/skip", object{"step": "a", "reason": "sudah diambil", "output": object{"record": object{"id": "t-1"}}}); g.status != http.StatusOK {
		t.Fatalf("%d %s", g.status, g.body)
	}
	w.work()
	w.wants(rules.Completed, "note t-1")
	s.refuses(http.StatusConflict, "ended", admin, "POST", run+"/cancel", object{"reason": "x"})
	if list := s.asks(admin, "GET", "/run?status=completed", nil).list(t); len(list) != 1 || list[0]["ended"].(object)["as"] != "completed" {
		t.Errorf("a list says how a process ended: %v", list)
	}
	log := s.asks(admin, "GET", run+"/log?limit=100", nil).list(t)
	if i := slices.IndexFunc(log, func(l object) bool { return l["code"] == "skipped" }); i < 0 || log[i]["who"].(object)["name"] != "Admin" {
		t.Errorf("%v", log)
	}
}

func TestDraftsAndPublishing(t *testing.T) {
	w := play(t, threeTakes())
	s := w.serves()
	draft := s.asks(admin, "GET", "/flow/tiga/draft", nil)
	if draft.header.Get("ETag") != `"0"` || draft.json(t)["basedOn"] != 1.0 {
		t.Fatalf("%v %s", draft.header, draft.body)
	}
	document := draft.json(t)["document"].(object)
	document["view"] = object{"folded": []any{"a"}}
	if g := s.asks(admin, "PUT", "/flow/tiga/draft", object{"document": document}, "If-Match", `"0"`); g.json(t)["differs"] != false || g.header.Get("ETag") != `"0"` {
		t.Errorf("only the drawing changed: %v %s", g.header, g.body)
	}
	if view := s.asks(admin, "GET", "/flow/tiga/draft", nil).json(t)["document"].(object)["view"]; fmt.Sprint(view) != "map[folded:[a]]" {
		t.Errorf("%v", view)
	}
	steps := document["steps"].([]any)
	steps[2].(object)["next"] = "gone"
	saved := s.asks(admin, "PUT", "/flow/tiga/draft", object{"document": document}, "If-Match", `"0"`)
	problems, _ := saved.json(t)["problems"].([]any) // warnings come too: refusals that lead nowhere
	if saved.json(t)["differs"] != true || !slices.ContainsFunc(problems, func(p any) bool { return p.(object)["code"] == "step-missing" }) {
		t.Errorf("%s", saved.body)
	}
	s.refuses(http.StatusPreconditionFailed, "changed", admin, "PUT", "/flow/tiga/draft", object{"document": document}, "If-Match", `"0"`)
	wrong := s.refuses(http.StatusConflict, "problems", admin, "POST", "/flow/tiga/publish", object{}, "If-Match", saved.header.Get("ETag"))
	if first, _ := first1(wrong["errors"]).(object); first["code"] != "step-missing" || first["field"] != "next" || first["step"] == nil || first["level"] != "error" {
		t.Errorf("%v", wrong)
	}
	s.refuses(http.StatusBadRequest, "shape", admin, "PUT", "/flow/tiga/draft", object{"document": object{"apiVersion": "flow/v1", "kind": "Flow", "name": "tiga", "steps": []any{object{"id": "x", "type": "vote"}}}})
	steps[2].(object)["next"] = "done"
	document["title"] = "Tiga kali"
	saved = s.asks(admin, "PUT", "/flow/tiga/draft", object{"document": document})
	reader := caller{"usr-edit", "Edi", nil, []string{"flow:flow:read", "flow:flow:update", "flow:flow:publish"}}
	rights := s.refuses(http.StatusForbidden, "rights", reader, "POST", "/flow/tiga/publish", object{}, "If-Match", saved.header.Get("ETag"))
	if len(rights["errors"].([]any)) != 3 {
		t.Errorf("%v", rights)
	}
	out := s.asks(admin, "POST", "/flow/tiga/publish", object{"note": "Judul baru"}, "If-Match", saved.header.Get("ETag"))
	if v := out.json(t); out.status != http.StatusCreated || v["number"] != 2.0 || v["note"] != "Judul baru" || v["publishedBy"].(object)["name"] != "Admin" {
		t.Errorf("%d %s", out.status, out.body)
	}
	s.refuses(http.StatusConflict, "unchanged", admin, "POST", "/flow/tiga/publish", object{})
	document["title"] = "Belum selesai"
	mine := s.asks(admin, "PUT", "/flow/tiga/draft", object{"document": document})
	if back := s.asks(admin, "POST", "/flow/tiga/publish", object{"version": 1, "note": "kembali"}); back.status != http.StatusCreated || back.json(t)["number"] != 3.0 {
		t.Errorf("%d %s", back.status, back.body)
	}
	// what somebody was working on is still there, and is based on what is no longer the newest
	if left := s.asks(admin, "GET", "/flow/tiga/draft", nil); left.header.Get("ETag") != mine.header.Get("ETag") || left.json(t)["document"].(object)["title"] != "Belum selesai" {
		t.Errorf("an older version took the draft away: %v %s", left.header, left.body)
	}
	s.refuses(http.StatusConflict, "behind", admin, "POST", "/flow/tiga/publish", object{}, "If-Match", mine.header.Get("ETag"))
	if gone := s.asks(admin, "DELETE", "/flow/tiga/draft", nil); gone.status != http.StatusNoContent {
		t.Errorf("%d %s", gone.status, gone.body)
	}
	one := s.asks(admin, "GET", "/flow/tiga", nil).json(t)
	if one["version"].(object)["number"] != 3.0 || one["draft"] != nil || one["state"] != "active" {
		t.Errorf("%v", one)
	}
	if versions := s.asks(admin, "GET", "/flow/tiga/version", nil).list(t); len(versions) != 3 {
		t.Errorf("%v", versions)
	}
	if page := s.asks(admin, "GET", "/flow/tiga/version?limit=1&offset=1", nil); page.header.Get("X-Total-Count") != "3" || len(page.list(t)) != 1 || page.list(t)[0]["number"] != 2.0 {
		t.Errorf("%v %s", page.header, page.body)
	}
	made := s.asks(admin, "POST", "/flow", object{"title": "Pesanan Khusus", "from": object{"flow": "tiga", "version": 2}})
	if m := made.json(t); made.status != http.StatusCreated || m["id"] != "pesanan-khusus" || m["state"] != "draft" || m["origin"] != "canvas" {
		t.Errorf("%d %s", made.status, made.body)
	}
	s.refuses(http.StatusConflict, "exists", admin, "POST", "/flow", object{"title": "pesanan khusus", "from": "empty"})
	if found := s.asks(admin, "GET", "/flow?q=KHUSUS&limit=1", nil); found.header.Get("X-Total-Count") != "1" || found.list(t)[0]["id"] != "pesanan-khusus" {
		t.Errorf("%v %s", found.header, found.body)
	}
	tried := s.asks(admin, "POST", "/flow/tiga/draft/try", object{"start": object{"id": "t-1"}, "answers": object{"b": object{"refused": "not-enough"}}})
	if body := tried.json(t); tried.status != http.StatusOK || body["end"].(object)["as"] != "undone" {
		t.Errorf("%d %s", tried.status, tried.body)
	}
	// what it begins with is a record as its own API has it, and the flow reads it by the names of the list
	told := flow("tiga", onCreated, act("a", "note", "done", object{"input": object{"record": object{"from": "start"}, "text": object{"from": "start.maker"}}}), clone(done))
	tried = s.asks(admin, "POST", "/flow/tiga/draft/try", object{"document": told, "start": object{"id": "t-1", "party": []any{object{"role": "maker", "name": "Rina"}}}})
	if !strings.Contains(tried.body, `"value":"Rina"`) || tried.json(t)["end"].(object)["step"] != "done" {
		t.Errorf("%d %s", tried.status, tried.body)
	}
	if g := s.asks(admin, "GET", "/flow/tiga/version/2/export", nil); g.status != http.StatusOK || !strings.Contains(g.body, "title: Tiga kali\n") {
		t.Errorf("%d %s", g.status, g.body)
	}
	catalog := s.asks(admin, "GET", "/catalog", nil)
	if body := catalog.json(t); len(body["steps"].([]any)) != 11 || len(body["components"].([]any)) != 1 {
		t.Errorf("%s", catalog.body[:200])
	}
	if g := s.asks(admin, "GET", "/catalog", nil, "If-None-Match", catalog.header.Get("ETag")); g.status != http.StatusNotModified {
		t.Errorf("%d", g.status)
	}
	if used := s.asks(admin, "GET", "/catalog/used", nil).json(t); used["actions"].(object)["box.thing.take"] == nil || used["events"].(object)["box.thing.created"] == nil {
		t.Errorf("%v", used)
	}
	s.refuses(http.StatusNotFound, "", admin, "GET", "/flow/tidak-ada", nil)
}

// Every example in the contract has the form of a real answer: the same names, with values of the same kind.
func TestAnswersAreAsPromised(t *testing.T) {
	data, err := os.ReadFile(os.Getenv("FLOW_API"))
	if err != nil {
		t.Skip("FLOW_API is not the contract")
	}
	w := play(t, asks(nil))
	w.box.has("t-1", 5)
	w.begins("t-1", object{"price": object{"value": 5, "unit": "IDR"}}).work()
	s := w.serves()
	task := s.asks(decider, "GET", "/task?mine=true", nil).list(t)[0]["id"].(string)
	run := w.only().run.ID
	for start, path := range map[string]string{
		"[{ \"id\": \"0197f1c2": "/run", "{ \"startedBy\"": "/run/" + run, "[{ \"at\"": "/run/" + run + "/log", "{ \"id\": \"tsk-88\"": "/task/" + task,
		"{ \"components\"": "/catalog", "{ \"lagSeconds\"": "/engine", "[{ \"id\": \"pesanan-sampai-tagihan\"": "/flow",
	} {
		promised := exampleIn(t, string(data), start)
		real := s.asks(admin, "GET", path, nil)
		var answer any
		if err := json.Unmarshal([]byte(real.body), &answer); err != nil || real.status != http.StatusOK {
			t.Errorf("%s: %d %s", path, real.status, real.body)
			continue
		}
		there := pathsOf(first1(answer), "")
		for _, name := range topNames(first1(promised)) {
			if !slices.Contains(there, name) {
				t.Errorf("%s: the contract has %q, the answer does not (%v)", path, name, topNames(first1(answer)))
			}
		}
	}
}

func first1(v any) any {
	if list, ok := v.([]any); ok && len(list) > 0 {
		return list[0]
	}
	return v
}

func topNames(v any) []string {
	m, _ := v.(object)
	return sortedKeys(m)
}

// exampleIn finds a JSON example in the contract by how it begins.
func exampleIn(t *testing.T, text, start string) any {
	t.Helper()
	i := strings.Index(text, "```json\n"+start)
	if i < 0 {
		t.Fatalf("no example begins with %s", start)
	}
	block := text[i+len("```json\n"):]
	block = block[:strings.Index(block, "```")]
	for _, r := range []struct{ from, to string }{{`\[\s*…\s*\]`, "[]"}, {`\{\s*…\s*\}`, "{}"}, {`,\s*…`, ""}, {`…`, "x"}} {
		block = regexp.MustCompile(r.from).ReplaceAllString(block, r.to)
	}
	var out any
	if err := json.Unmarshal([]byte(block), &out); err != nil {
		t.Fatalf("%s: %v", start, err)
	}
	return out
}
