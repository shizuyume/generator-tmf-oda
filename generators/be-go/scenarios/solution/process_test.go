//go:build integration

package app

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"

	"example.com/golden/demo/internal/platform/auth"
	"example.com/golden/demo/internal/platform/config"
	"example.com/golden/demo/internal/platform/entry"
	"example.com/golden/demo/internal/platform/migrate"
	"example.com/golden/demo/migrations"
)

// The demo solution: share and split (the same API of TM Forum), buy and check (domains; people
// sign in at check), and note (built in: it writes down what happens to it).

const secret = "a-secret-that-every-process-has-in-common"

// where is the database of the tests, disposable.
func where(t *testing.T) string {
	t.Helper()
	db := os.Getenv("TEST_DATABASE_URL")
	if db == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	return db
}

// empty starts from a database without any table.
func empty(t *testing.T) string {
	t.Helper()
	db := where(t)
	if err := migrate.Down(db, migrations.FS, migrations.Dirs, migrate.All); err != nil {
		t.Fatal(err)
	}
	return db
}

func freePort(t *testing.T) int {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

// proc is a process of the application, as far as one test binary can have several.
type proc struct {
	url  string
	stop func()
}

// settingsOf a process called name that serves components.
func settingsOf(t *testing.T, name, components string, port int) map[string]string {
	t.Helper()
	may := filepath.Join(t.TempDir(), "rbac.yaml")
	if err := os.WriteFile(may, []byte(`roles: {api-key: ["*"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	return map[string]string{"DATABASE_URL": where(t), "SERVICE_NAME": name, "HOST": "127.0.0.1", "PORT": strconv.Itoa(port), "COMPONENTS": components, "PEERS": "",
		"AUTH_MODE": "entry", "ENTRY_SECRET": secret, "API_KEY": testKey, "RBAC_FILE": may, "BROKER": "none", "LOG_LEVEL": "error",
		"OUTBOX_POLL_INTERVAL": "50ms", "SHUTDOWN_DELAY": "0s", "RATE_LIMIT_RPS": "0"}
}

// loaded is what a command of the application reads from settings.
func loaded(t *testing.T, command string, settings map[string]string) *config.Config {
	t.Helper()
	for k, v := range settings {
		t.Setenv(k, v)
	}
	cfg, err := config.Load(command)
	if err != nil {
		t.Fatal(err)
	}
	return cfg
}

// processOf serves components; the others are at PEERS.
func processOf(t *testing.T, name, components string, port int, more map[string]string) *config.Config {
	t.Helper()
	settings := settingsOf(t, name, components, port)
	for k, v := range more {
		settings[k] = v
	}
	return loaded(t, "serve", settings)
}

func start(t *testing.T, cfg *config.Config) *proc {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- serve(ctx, cfg, slog.New(slog.NewTextHandler(io.Discard, nil))) }()
	p := &proc{url: "http://127.0.0.1:" + strconv.Itoa(cfg.Port)}
	var once sync.Once
	p.stop = func() {
		once.Do(func() {
			cancel()
			if err := <-done; err != nil {
				t.Errorf("%s: %v", cfg.ServiceName, err)
			}
		})
	}
	t.Cleanup(p.stop)
	for end := time.Now().Add(15 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		if resp, err := http.Get(p.url + "/ready"); err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return p
			}
		}
		select {
		case err := <-done:
			t.Fatalf("%s did not start: %v", cfg.ServiceName, err)
		default:
		}
		if time.Now().After(end) {
			t.Fatalf("%s is not ready", cfg.ServiceName)
		}
	}
}

// ask sends a request; proof is a header and its value.
func (p *proc) ask(t *testing.T, method, path, body, header, value string) (int, map[string]any) {
	t.Helper()
	req, err := http.NewRequest(method, p.url+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if header != "" {
		req.Header.Set(header, value)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp.StatusCode, out
}

func eventually(t *testing.T, what string, is func() bool) {
	t.Helper()
	for end := time.Now().Add(10 * time.Second); !is(); time.Sleep(50 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("not within 10 seconds: %s", what)
		}
	}
}

// wire is the way to the database, and can be cut (nobody answers) or fall silent (nothing comes through).
type wire struct {
	net.Listener
	to     string
	mu     sync.Mutex
	conns  []net.Conn
	silent atomic.Bool
}

func wired(t *testing.T, address string) (*wire, string) {
	t.Helper()
	u, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	w := &wire{to: u.Host}
	if u.Port() == "" {
		w.to = net.JoinHostPort(u.Hostname(), "5432")
	}
	if w.Listener, err = net.Listen("tcp", "127.0.0.1:0"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(w.cut)
	go func() {
		for {
			c, err := w.Accept()
			if err != nil {
				return
			}
			up, err := net.Dial("tcp", w.to)
			if err != nil {
				_ = c.Close()
				continue
			}
			w.mu.Lock()
			w.conns = append(w.conns, c, up)
			w.mu.Unlock()
			go w.pass(c, up)
			go w.pass(up, c)
		}
	}()
	u.Host = w.Addr().String()
	return w, u.String()
}

func (w *wire) pass(from, to net.Conn) {
	defer to.Close()
	b := make([]byte, 32<<10)
	for {
		n, err := from.Read(b)
		if err != nil {
			return
		}
		if !w.silent.Load() {
			if _, err := to.Write(b[:n]); err != nil {
				return
			}
		}
	}
}

func (w *wire) cut() {
	_ = w.Listener.Close()
	w.mu.Lock()
	defer w.mu.Unlock()
	for _, c := range w.conns {
		_ = c.Close()
	}
}

// A copy whose database is really away is out of rotation in time, asked as deploy/ does: every two seconds, one no is
// enough, and no answer within three is a no.
func TestNotReadyWithoutTheDatabase(t *testing.T) {
	for what, c := range map[string]struct {
		away   func(*wire)
		within time.Duration
	}{
		"nobody answers there": {(*wire).cut, 3 * time.Second},
		"it has fallen silent": {func(w *wire) { w.silent.Store(true) }, 5 * time.Second},
	} {
		t.Run(what, func(t *testing.T) {
			elsewhere := map[string]string{"PEERS": "split=http://127.0.0.1:9,buy=http://127.0.0.1:9,check=http://127.0.0.1:9,note=http://127.0.0.1:9,depot=http://127.0.0.1:9"}
			if err := migrateUp(processOf(t, "ready", "share", freePort(t), elsewhere)); err != nil {
				t.Fatal(err)
			}
			w, through := wired(t, where(t))
			elsewhere["DATABASE_URL"] = through
			p := start(t, processOf(t, "ready", "share", freePort(t), elsewhere))
			client := &http.Client{Timeout: 3 * time.Second}
			ready := func() bool {
				resp, err := client.Get(p.url + "/ready")
				if err != nil {
					return false
				}
				_ = resp.Body.Close()
				return resp.StatusCode == http.StatusOK
			}
			if !ready() {
				t.Fatal("not ready with its database")
			}
			c.away(w)
			begin := time.Now()
			for next := time.NewTicker(2 * time.Second); ready() && time.Since(begin) < 15*time.Second; {
				<-next.C
			}
			if took := time.Since(begin); took > c.within {
				t.Errorf("out of rotation after %v", took)
			}
			w.cut() // so that what waits for an answer ends with the test
		})
	}
}

func open(t *testing.T, cfg *config.Config) *gorm.DB {
	t.Helper()
	db, err := openDB(context.Background(), cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if c, err := db.DB(); err == nil {
			_ = c.Close()
		}
	})
	return db
}

// Two processes that start together both want to make the tables.
func TestSolutionMigratesAtOnce(t *testing.T) {
	db := empty(t)
	cfg := processOf(t, "both", "", 1, map[string]string{"AUTH_MODE": "password"})
	errs := make(chan error, 2)
	for range 2 {
		go func() { errs <- migrateUp(cfg) }()
	}
	for range 2 {
		if err := <-errs; err != nil {
			t.Error(err)
		}
	}
	states, err := migrate.Status(db, migrations.FS, migrations.Dirs)
	if err != nil || len(states) != len(migrations.Dirs) {
		t.Fatalf("%v %v", states, err)
	}
	for _, s := range states {
		if s.Dirty || s.Version != s.Latest {
			t.Errorf("%+v", s)
		}
	}
	// every table a component says it has is there, and starts with its name
	conn := open(t, cfg)
	for _, c := range components {
		for _, table := range c.tables {
			var there bool
			if err := conn.Raw(`SELECT to_regclass(?) IS NOT NULL`, `"`+table+`"`).Scan(&there).Error; err != nil || !there || !strings.HasPrefix(table, c.name+"_") {
				t.Errorf("%s: table %s: %t %v", c.name, table, there, err)
			}
		}
	}
}

// Two processes with one database: each answers for its components, and the events of all of
// them arrive, also while the process that takes them is away.
func TestSolutionInTwoProcesses(t *testing.T) {
	empty(t)
	a, b := freePort(t), freePort(t)
	at := func(port int, names ...string) string {
		var out []string
		for _, n := range names {
			out = append(out, n+"=http://127.0.0.1:"+strconv.Itoa(port))
		}
		return strings.Join(out, ",")
	}
	left := processOf(t, "left", "share,split,buy,depot", a, map[string]string{"PEERS": at(b, "check", "note")})
	right := processOf(t, "right", "check,note", b, map[string]string{"PEERS": at(a, "share", "split", "buy", "depot"), "AUTH_MODE": "password"})
	for _, cfg := range []*config.Config{left, right} {
		if err := migrateUp(cfg); err != nil {
			t.Fatal(err)
		}
	}
	db := open(t, left)
	notes := func(like string) (n int64) {
		t.Helper()
		if err := db.Table("note_note").Where(`"id" LIKE ?`, like).Count(&n).Error; err != nil {
			t.Fatal(err)
		}
		return n
	}
	one, two := start(t, left), start(t, right)
	const list = "/tmf-api/revenueSharingAlgorithmManagement/v5/partyRevSharingAlgorithm"

	if code, _ := one.ask(t, http.MethodGet, list, "", "X-API-Key", testKey); code != http.StatusOK {
		t.Errorf("its own component: %d", code)
	}
	for path, p := range map[string]*proc{"/api/echo/v1/note": one, list: two, "/metrics": one} {
		if code, _ := p.ask(t, http.MethodGet, path, "", "X-API-Key", testKey); code != http.StatusNotFound {
			t.Errorf("%s is not served here: %d", path, code)
		}
	}
	if code, body := one.ask(t, http.MethodGet, list, "", "", ""); code != http.StatusUnauthorized || body["problem"] != "session" {
		t.Errorf("nobody: %d %v", code, body)
	}
	eventually(t, "the work in the background has begun", func() bool { return notes("run-right") == 1 })
	if notes("run-left") != 0 {
		t.Error("work in the background belongs to the process that serves the component")
	}

	// somebody another process has identified, and the orchestrator, which is offered nothing here
	who := func(p *auth.Principal) string {
		t.Helper()
		r, _ := http.NewRequest(http.MethodGet, "/", nil)
		if err := entry.Sign(r.WithContext(auth.NewContext(context.Background(), p)), entry.Config{Application: application, Secret: secret}); err != nil {
			t.Fatal(err)
		}
		return r.Header.Get("Authorization")
	}
	reader := who(&auth.Principal{Subject: "usr-1", Permissions: []string{"share:partyRevSharingAlgorithm:list"}})
	for what, c := range map[string]struct {
		method, body, proof string
		want                int
	}{
		"may read":           {http.MethodGet, "", reader, http.StatusOK},
		"may not write":      {http.MethodPost, `{}`, reader, http.StatusForbidden},
		"the orchestrator":   {http.MethodGet, "", who(&auth.Principal{Subject: entry.System, Unrestricted: true}), http.StatusForbidden},
		"a token of nobody":  {http.MethodGet, "", "Bearer nothing", http.StatusUnauthorized},
		"the key as a token": {http.MethodGet, "", "Bearer " + testKey, http.StatusUnauthorized},
	} {
		if code, body := one.ask(t, c.method, list, c.body, "Authorization", c.proof); code != c.want {
			t.Errorf("%s: %d %v", what, code, body)
		}
	}

	two.stop()
	code, made := one.ask(t, http.MethodPost, list, `{"@type":"PartyRevSharingAlgorithm","name":"one"}`, "X-API-Key", testKey)
	if code != http.StatusCreated {
		t.Fatalf("create: %d %v", code, made)
	}
	eventually(t, "the event is handed over while the process that takes it is away", func() bool { return notes("event-%") > 0 })
}

// The program itself: it knows its commands, and does not outlive whoever started it.
func TestSolutionProgram(t *testing.T) {
	db := empty(t)
	bin := filepath.Join(t.TempDir(), "demo")
	if runtime.GOOS == "windows" {
		bin += ".exe"
	}
	build := exec.Command("go", "build", "-o", bin, "./cmd/demo")
	build.Dir = filepath.Join("..", "..")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	port := freePort(t)
	env := append(os.Environ(), "DATABASE_URL="+db, "MIGRATE_DATABASE_URL=", "HOST=127.0.0.1", "PORT="+strconv.Itoa(port), "COMPONENTS=", "PEERS=", "AUTH_MODE=password",
		"BROKER=none", "SHUTDOWN_DELAY=0s", "METRICS_ENABLED=false", "RUN_WITH_PARENT=true", "LOG_LEVEL=error")
	run := func(want int, args ...string) string {
		t.Helper()
		cmd := exec.Command(bin, args...)
		cmd.Env = env
		cmd.Stdin = strings.NewReader("") // closed at once: a command that is short is over before it matters
		out, err := cmd.CombinedOutput()
		if cmd.ProcessState == nil || cmd.ProcessState.ExitCode() != want {
			t.Errorf("%v: %v\n%s", args, err, out)
		}
		return string(out)
	}
	env = append(env, "RUN_WITH_PARENT=false")
	if out := run(0, "database", "create"); !strings.Contains(out, "is there") {
		t.Errorf("database create: %s", out)
	}
	if out := run(0, "migrate", "up"); !strings.Contains(out, "check") || !strings.Contains(out, " tables  was version 0") {
		t.Errorf("migrate up: %s", out)
	}
	if out := run(0, "migrate", "up"); strings.Contains(out, "was version 0") {
		t.Errorf("migrate up again: %s", out)
	}
	if out := run(0, "migrate", "tables", "note"); strings.TrimSpace(out) != "note (Catatan): 1 tables\n  note_note" {
		t.Errorf("migrate tables: %q", out)
	}
	if out := run(0, "notes", "remember", "this"); !strings.Contains(out, "[remember this]") {
		t.Errorf("a command of a built-in component: %s", out)
	}
	if out := run(1, "nothing"); !strings.Contains(out, "notes …") {
		t.Errorf("unknown command: %s", out)
	}
	run(1, "ready")

	env = append(env, "RUN_WITH_PARENT=true")
	cmd := exec.Command(bin, "serve")
	cmd.Env = env
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	ended := make(chan error, 1)
	go func() { ended <- cmd.Wait() }()
	t.Cleanup(func() { _ = cmd.Process.Kill() })
	env = append(env, "RUN_WITH_PARENT=false")
	for end := time.Now().Add(15 * time.Second); ; time.Sleep(100 * time.Millisecond) {
		probe := exec.Command(bin, "ready")
		probe.Env = env
		if probe.Run() == nil {
			break
		}
		if time.Now().After(end) {
			t.Fatal("it did not start")
		}
	}
	_ = in.Close() // whoever started it is gone
	select {
	case err := <-ended:
		if err != nil {
			t.Errorf("it ended with %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Error("it is still running without anybody who started it")
	}
}
