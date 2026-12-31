//go:build integration

package flow

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"gorm.io/gorm"

	"example.com/svc/internal/platform/broker"
	"example.com/svc/internal/platform/database"
	"example.com/svc/internal/platform/entry"
	"example.com/svc/internal/platform/flow/rules"
	"example.com/svc/internal/platform/migrate"
	"example.com/svc/migrations"
)

type object = map[string]any

// ── the component that is played ──

// boxCapabilities is what the played component can do: it keeps things, takes and puts back pieces of
// them, marks them, and writes notes that nobody can take back.
var boxCapabilities = func() []byte {
	field := func(kind, title string, more object) object {
		out := object{"type": kind, "title": title}
		for k, v := range more {
			out[k] = v
		}
		return out
	}
	thing := field("reference", "Benda", object{"to": "box.thing", "required": true})
	record := field("record", "Benda", object{"to": "box.thing"})
	action := func(title, path string, input object, refusals []any, undo object, emits ...any) object {
		return object{"title": title, "resource": "thing", "kind": "change", "call": object{"method": "POST", "path": path, "idempotent": true, "keptFor": "forever"}, "input": input,
			"output": object{"record": record, "done": field("text", "Nomor", object{"at": "header:X-Action-Id", "hidden": true})}, "refusals": refusals, "undo": undo, "permission": "box:thing:change", "emits": emits}
	}
	event := func(title, what, kind string) object {
		return object{"title": title, "resource": "thing", "eventType": "Thing" + kind + "Event", "exchange": "box.events", "permission": "box:thing:read"}
	}
	list := object{
		"apiVersion": "capabilities/v1", "component": "box", "title": "Kotak", "language": "id", "source": object{"domain": "box"}, "revision": "0123456789abcdef", "basePath": "/api/box/v1",
		"resources": object{"thing": object{"title": "Benda", "nameField": []any{"name"}, "path": "/thing", "fields": object{
			"name": field("text", "Nama", nil), "state": field("text", "Status", nil), "count": field("integer", "Jumlah", nil), "price": field("money", "Harga", nil), "maker": field("text", "Pembuat", object{"at": "party[role=maker].name"}), "secret": field("text", "Rahasia", nil),
			"owner": field("reference", "Pemilik", object{"to": nil, "personal": true}), "line": field("list", "Isi", object{"of": object{"sku": field("text", "Kode", nil), "count": field("integer", "Jumlah", nil)}})}}},
		"events": object{"box.thing.created": event("Benda dibuat", "created", "Create"), "box.thing.changed": event("Benda berubah", "changed", "AttributeValueChange"),
			"box.thing.stateChanged": event("Status benda berubah", "stateChanged", "StateChange")},
		"actions": object{
			"box.thing.take": action("Ambil", "/thing/{record}/take", object{"record": thing, "count": field("integer", "Jumlah", nil)}, []any{object{"code": "not-enough", "title": "Tidak cukup"}},
				object{"action": "box.thing.put", "input": object{"record": "output.record", "done": "output.done"}, "title": "Taruh lagi"}, "box.thing.changed"),
			"box.thing.put":  action("Taruh", "/thing/{record}/put", object{"record": thing, "done": field("text", "Nomor", nil)}, []any{object{"code": "gone", "title": "Sudah tidak ada"}}, object{"never": "Tidak perlu"}, "box.thing.changed"),
			"box.thing.note": action("Catat", "/thing/{record}/note", object{"record": thing, "text": field("text", "Isi", nil)}, []any{}, object{"never": "Catatan tidak dihapus"}, "box.thing.changed"),
		},
		"queries": object{"box.thing.find": object{"title": "Cari benda", "resource": "thing", "call": object{"method": "GET", "path": "/thing"}, "filters": []any{"name", "state"}, "permission": "box:thing:list"}},
	}
	data, err := json.Marshal(list)
	if err != nil {
		panic(err)
	}
	return data
}()

// box plays the component. It carries out an action once for a key and remembers the answer, whether it
// was a yes or a no, as our components do.
type box struct {
	mu      sync.Mutex
	things  map[string]object
	stock   map[string]int
	replies map[string]reply
	did     []string // what happened, in order: take t-1, put t-1, …
	asked   []*http.Request
	// how says what happens to a request that comes in: nothing for an ordinary one.
	how func(r *http.Request, action string) string
	// hidden are the things that somebody may not see.
	hidden map[string][]string
	down   bool
}

type reply struct {
	hash   string
	status int
	body   []byte
	id     string
}

func newBox() *box {
	return &box{things: map[string]object{}, stock: map[string]int{}, replies: map[string]reply{}, hidden: map[string][]string{}}
}

func (b *box) has(id string, stock int) *box {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.things[id], b.stock[id] = object{"id": id, "name": "Benda " + id, "state": "new"}, stock
	return b
}

func (b *box) effects() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return slices.Clone(b.did)
}

func (b *box) count(what string) int {
	n := 0
	for _, x := range b.effects() {
		if x == what {
			n++
		}
	}
	return n
}

// RoundTrip is the way in without a network.
func (b *box) RoundTrip(r *http.Request) (*http.Response, error) {
	how, action := "", r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	b.mu.Lock()
	b.asked = append(b.asked, r)
	if b.how != nil {
		how = b.how(r, action)
	}
	if b.down {
		how = "away"
	}
	b.mu.Unlock()
	switch how {
	case "away":
		return nil, errAway
	case "lost": // it never arrived, but nobody can tell
		return nil, io.ErrUnexpectedEOF
	case "busy":
		return b.says(http.StatusServiceUnavailable, object{"message": "busy"}, ""), nil
	case "slow":
		select {
		case <-r.Context().Done():
			return nil, r.Context().Err()
		case <-time.After(300 * time.Millisecond):
		}
	}
	res := b.serve(r, action)
	if how == "unheard" { // it was done, and the answer is lost
		return nil, io.ErrUnexpectedEOF
	}
	return res, nil
}

func (b *box) says(status int, body any, done string) *http.Response {
	data, _ := json.Marshal(body)
	h := http.Header{"Content-Type": {"application/json"}}
	if done != "" {
		h.Set("X-Action-Id", done)
	}
	return &http.Response{StatusCode: status, Header: h, Body: io.NopCloser(bytes.NewReader(data))}
}

func (b *box) serve(r *http.Request, action string) *http.Response {
	b.mu.Lock()
	defer b.mu.Unlock()
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/box/v1/thing"), "/")
	if r.Method == http.MethodGet {
		return b.read(r, parts)
	}
	id := parts[1]
	body, _ := io.ReadAll(r.Body)
	key, hash := r.Header.Get("Idempotency-Key"), r.URL.Path+string(body)
	if old, ok := b.replies[key]; ok {
		if old.hash != hash {
			return b.says(http.StatusUnprocessableEntity, object{"message": "the key was used for something else"}, "")
		}
		return &http.Response{StatusCode: old.status, Header: http.Header{"X-Action-Id": {old.id}}, Body: io.NopCloser(bytes.NewReader(old.body))}
	}
	answer := func(status int, body any) *http.Response {
		data, _ := json.Marshal(body)
		b.replies[key] = reply{hash, status, data, "act-" + key}
		return &http.Response{StatusCode: status, Header: http.Header{"X-Action-Id": {"act-" + key}}, Body: io.NopCloser(bytes.NewReader(data))}
	}
	thing := b.things[id]
	if thing == nil {
		return answer(http.StatusNotFound, object{"message": "there is no " + id})
	}
	if action == "take" && b.stock[id] <= 0 {
		return answer(http.StatusConflict, object{"problem": "not-enough", "message": "Tidak cukup"})
	}
	b.stock[id] += map[string]int{"take": -1, "put": 1}[action]
	b.did = append(b.did, action+" "+id)
	return answer(http.StatusOK, thing)
}

func (b *box) read(r *http.Request, parts []string) *http.Response {
	who, _ := entry.Who(r.Context())
	sees := func(id string) bool { return b.things[id] != nil && !slices.Contains(b.hidden[id], who.ID) }
	if len(parts) > 1 && parts[1] != "" {
		if !sees(parts[1]) {
			return b.says(http.StatusNotFound, object{"message": "not found"}, "")
		}
		return b.says(http.StatusOK, b.things[parts[1]], "")
	}
	out := []object{}
	for _, id := range sortedKeys(b.things) {
		if strings.Contains(r.URL.RawQuery, "%27"+id+"%27") || !strings.Contains(r.URL.RawQuery, "filter") {
			out = append(out, b.things[id])
		}
	}
	return b.says(http.StatusOK, out, "")
}

// To makes the box the way to every component. The address is that of its API, as the application gives it.
func (b *box) To(component string) (*http.Client, string, error) {
	return &http.Client{Transport: b}, "http://" + component + "/api/box/v1", nil
}

// ── the engine on a real database ──

type world struct {
	*Engine
	t   *testing.T
	box *box
	ctx context.Context
}

func databaseURL(t testing.TB) string {
	t.Helper()
	u := os.Getenv("TEST_DATABASE_URL")
	if u == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	return u
}

func connect(t testing.TB) *gorm.DB {
	t.Helper()
	db, err := database.Open(context.Background(), database.Config{URL: databaseURL(t), MaxOpen: 20, MaxIdle: 10, ConnMaxLifetime: time.Minute, StatementTimeout: 30 * time.Second, LockTimeout: 10 * time.Second,
		SlowThreshold: time.Minute, Logger: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return db
}

var tables sync.Once

// empty starts from tables without anything in them.
func empty(t testing.TB, db *gorm.DB) {
	t.Helper()
	tables.Do(func() {
		dirs := append(slices.Clone(migrations.Platform), "flow")
		if err := migrate.Down(databaseURL(t), migrations.FS, migrations.Dirs, migrate.All); err != nil {
			t.Fatal(err)
		}
		if err := migrate.Up(databaseURL(t), migrations.FS, dirs); err != nil {
			t.Fatal(err)
		}
	})
	if err := db.Exec(`TRUNCATE "flow_flow", "flow_version", "flow_interest", "flow_event", "flow_run", "flow_step", "flow_task", "flow_absence", "flow_log", "flow_reply", "outbox" RESTART IDENTITY CASCADE`).Error; err != nil {
		t.Fatal(err)
	}
}

func given(flows ...object) fstest.MapFS {
	out := fstest.MapFS{"capabilities/box.json": {Data: boxCapabilities}}
	for i, f := range flows {
		data, err := json.Marshal(object{"path": fmt.Sprintf("flows/%v.yaml", f["name"]), "number": 1, "document": f})
		if err != nil {
			panic(err)
		}
		out[fmt.Sprintf("flows/%v.json", f["name"])] = &fstest.MapFile{Data: data}
		_ = i
	}
	return out
}

func engineOn(t testing.TB, db *gorm.DB, b *box, flows ...object) *Engine {
	t.Helper()
	zone, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	level := slog.LevelError
	if testing.Verbose() {
		level = slog.LevelWarn
	}
	e, err := New(Config{DB: db, Logger: slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: level})), Zone: zone, Language: "id", Application: "flows", Exchange: "flow.events", BasePath: "api/flow/v1",
		Given: given(flows...), Peers: b, Idle: 20 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range e.paces {
		p.every = 0
	}
	return e
}

// play sets up an engine with flows; nobody works until run is called.
func play(t *testing.T, flows ...object) *world {
	t.Helper()
	db, b := connect(t), newBox()
	empty(t, db)
	w := &world{Engine: engineOn(t, db, b, flows...), t: t, box: b, ctx: context.Background()}
	if err := w.Bring(w.ctx); err != nil {
		t.Fatal(err)
	}
	return w
}

// run has the engine work until the test ends.
func (w *world) run() *world {
	ctx, cancel := context.WithCancel(w.ctx)
	done := make(chan struct{})
	go func() { defer close(done); _ = w.Engine.Run(ctx) }()
	w.t.Cleanup(func() { cancel(); <-done })
	return w
}

// work does everything that is due, in this goroutine: events first.
func (w *world) work() *world {
	w.t.Helper()
	for range 10000 {
		heard, err := w.hear(w.ctx)
		if err != nil {
			w.t.Fatal(err)
		}
		if heard {
			continue
		}
		more, err := w.step(w.ctx)
		if err != nil {
			w.t.Fatal(err)
		}
		if !more {
			return w
		}
	}
	w.t.Fatal("it never comes to rest")
	return w
}

var eventNumber int

// happens sends an event of the box, as the outbox does.
func (w *world) happens(what string, record object, more ...object) *world {
	w.t.Helper()
	eventNumber++
	w.sends(fmt.Sprintf("evt-%d", eventNumber), what, record, more...)
	return w
}

func (w *world) sends(id, what string, record object, more ...object) {
	w.t.Helper()
	kind := map[string]string{"created": "ThingCreateEvent", "changed": "ThingAttributeValueChangeEvent", "stateChanged": "ThingStateChangeEvent"}[what]
	body := object{"eventId": id, "eventTime": time.Now().UTC().Format(time.RFC3339Nano), "eventType": kind, "event": object{"thing": record}}
	for _, m := range more {
		for k, v := range m {
			body[k] = v
		}
	}
	data, _ := json.Marshal(body)
	if err := Direct(w.DB, given()).Publish(w.ctx, "box.events", broker.Message{ID: id, Type: kind, Body: data, Time: time.Now()}); err != nil {
		w.t.Fatal(err)
	}
}

// begins starts a process of a flow that an event of the box starts.
func (w *world) begins(id string, more object) *world {
	record := object{"id": id, "name": "Benda " + id, "state": "new"}
	for k, v := range more {
		record[k] = v
	}
	return w.happens("created", record, object{"by": object{"id": "usr-rina", "name": "Rina"}})
}

// ── looking ──

func (w *world) runs() []*process {
	w.t.Helper()
	var ids []string
	if err := w.DB.Raw(`SELECT "id" FROM "flow_run" ORDER BY "number"`).Scan(&ids).Error; err != nil {
		w.t.Fatal(err)
	}
	out := make([]*process, len(ids))
	for i, id := range ids {
		p, err := w.load(w.DB, id, false)
		if err != nil {
			w.t.Fatal(err)
		}
		out[i] = p
	}
	return out
}

func (w *world) only() *process {
	w.t.Helper()
	all := w.runs()
	if len(all) != 1 {
		w.t.Fatalf("%d processes, want one", len(all))
	}
	return all[0]
}

func (p *process) at(step string) *rules.Visit {
	for _, v := range slices.Backward(p.run.Visits) {
		if v.Step == step && v.Active() {
			return v
		}
	}
	return nil
}

func (p *process) story() string {
	var b strings.Builder
	fmt.Fprintf(&b, "#%d %s", p.run.Number, p.run.Status)
	if p.run.Ended != nil {
		fmt.Fprintf(&b, " (%s: %s)", p.run.Ended.As, p.run.Ended.Title)
	}
	for _, v := range p.run.Visits {
		fmt.Fprintf(&b, "\n  %d %s %s %s", v.Seq, v.Step, v.Kind, v.State)
		if v.Problem != nil {
			fmt.Fprintf(&b, " %s %v", v.Problem.Code, v.Problem.Params)
		}
	}
	return b.String()
}

// wants compares how the only process is and what happened in the box.
func (w *world) wants(status string, did ...string) *process {
	w.t.Helper()
	p := w.only()
	if got := w.box.effects(); p.run.Status != status || !slices.Equal(got, did) {
		w.t.Fatalf("want %s after %q, but %q happened:\n%s", status, did, got, p.story())
	}
	return p
}

// until waits for something that the engine does by itself.
func (w *world) until(what string, is func() bool) {
	w.t.Helper()
	for end := time.Now().Add(30 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if is() {
			return
		}
	}
	for _, p := range w.runs() {
		w.t.Log(p.story())
	}
	w.t.Fatalf("%s did not happen", what)
}

func (w *world) number(statement string, args ...any) (n int64) {
	w.t.Helper()
	if err := w.DB.Raw(statement, args...).Row().Scan(&n); err != nil {
		w.t.Fatal(err)
	}
	return n
}

// later moves everything that is known about time into the past: that is how a test waits for days.
func (w *world) later(d time.Duration) *world {
	w.t.Helper()
	back := func(ts ...*time.Time) {
		for _, t := range ts {
			if t != nil {
				*t = t.Add(-d)
			}
		}
	}
	for _, p := range w.runs() {
		back(&p.run.StartedAt)
		for _, v := range p.run.Visits {
			back(&v.StartedAt, v.EndedAt)
			if v.Due != nil && (v.Wait == nil || v.Due != v.Wait.Until) {
				back(v.Due)
			}
			if v.Call != nil {
				back(v.Call.FirstAt, v.Call.LastAt)
			}
			if v.Wait != nil {
				back(v.Wait.Until)
			}
			if err := w.DB.Exec(`UPDATE "flow_step" SET "started_at" = ?, "ended_at" = ?, "due_at" = ?, "call" = ?, "wait" = ? WHERE "run" = ? AND "seq" = ?`,
				v.StartedAt, v.EndedAt, v.Due, tojson(callOf(v)), tojson(v.Wait), p.run.ID, v.Seq).Error; err != nil {
				w.t.Fatal(err)
			}
		}
	}
	for _, s := range []string{`UPDATE "flow_run" SET "started_at" = "started_at" - ? * interval '1 second', "ended_at" = "ended_at" - ? * interval '1 second'`,
		`UPDATE "flow_event" SET "at" = "at" - ? * interval '1 second', "due_at" = "due_at" - ? * interval '1 second'`,
		`UPDATE "flow_task" SET "asked_at" = "asked_at" - ? * interval '1 second', "due_at" = "due_at" - ? * interval '1 second'`} {
		if err := w.DB.Exec(s, d.Seconds(), d.Seconds()).Error; err != nil {
			w.t.Fatal(err)
		}
	}
	return w
}

// ── flows ──

func flow(name string, start object, steps ...object) object {
	list := make([]any, len(steps))
	for i, s := range steps {
		if s["title"] == nil {
			s["title"] = s["id"]
		}
		list[i] = s
	}
	return object{"apiVersion": "flow/v1", "kind": "Flow", "name": name, "title": "Alur " + name, "start": start, "steps": list}
}

func with(f object, more object) object {
	for k, v := range more {
		f[k] = v
	}
	return f
}

var onCreated = object{"event": "box.thing.created"}

func act(id, action, next string, more ...object) object {
	out := object{"id": id, "type": "action", "action": "box.thing." + action, "input": object{"record": object{"from": "start"}}, "next": next}
	for _, m := range more {
		with(out, m)
	}
	return out
}

var done = object{"id": "done", "type": "end", "title": "Selesai"}

// three takes, notes nothing, and takes twice more: enough to take back.
func threeTakes() object {
	return flow("tiga", onCreated, act("a", "take", "b"), act("b", "take", "c"), act("c", "take", "done"), clone(done))
}

func clone(o object) object {
	data, _ := json.Marshal(o)
	var out object
	_ = json.Unmarshal(data, &out)
	return out
}
