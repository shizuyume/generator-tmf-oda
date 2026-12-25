//go:build integration

// Scenarios of the test domain (internal/domain/testdata/inspection.domain.yaml): what
// its people can and cannot do, over the complete HTTP stack and a real database.
// scripts/scenario.sh generates the service, puts these files into its internal/app
// and runs them.
package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/gin-gonic/gin"

	"example.com/tmf/inspection/internal/platform/auth"
	"example.com/tmf/inspection/internal/platform/config"
	"example.com/tmf/inspection/internal/platform/migrate"
	"example.com/tmf/inspection/internal/platform/observability"
	"example.com/tmf/inspection/internal/platform/runtime"
	"example.com/tmf/inspection/migrations"
)

const (
	base = "/tmf-api/siteInspection/v1"
	// seedPassword is that of everybody in the examples (session_test.go signs in with it).
	seedPassword = "inspection-seed-1"
)

// world is the service with a fresh database that holds the examples of the domain.
type world struct {
	t *testing.T
	e *gin.Engine
	d runtime.Deps
}

// people starts a world in which a request says who it is from (header X-Login), so a
// scenario about rights does not depend on signing in. Everything after that — what the
// person may do, and with which records — is the real thing.
func people(t *testing.T) *world {
	return start(t, func(d runtime.Deps) auth.Verifier { return byHeader{d} }, nil)
}

// start is the same with another way to tell who somebody is; nil = the session cookie.
func start(t *testing.T, who func(runtime.Deps) auth.Verifier, env map[string]string) *world {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	for k, v := range map[string]string{"DATABASE_URL": url, "AUTH_MODE": "password", "BROKER": "none", "LOG_LEVEL": "error", "RATE_LIMIT_RPS": "0",
		"FILES_DIR": t.TempDir(), "SEED_PASSWORD": seedPassword} {
		t.Setenv(k, v)
	}
	for k, v := range env {
		t.Setenv(k, v)
	}
	ok := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	cfg, err := config.Load()
	ok(err)
	ok(migrate.Down(url, migrations.FS, migrations.Dirs, migrate.All))
	ok(migrate.Up(url, migrations.FS, migrations.Dirs))
	log := observability.NewLogger(cfg.LogLevel, cfg.LogFormat)
	db, err := openDB(context.Background(), cfg, log)
	ok(err)
	rbac, err := policy(cfg)
	ok(err)
	d := deps(cfg, db, log, rbac)
	for _, c := range components {
		ok(c.seed(context.Background(), d, true))
	}
	ver := auth.Verifier(d.Accounts)
	if who != nil {
		ver = who(d)
	}
	e, stop, err := router(cfg, d, ver, observability.NewMetrics("test"), func() bool { return false })
	ok(err)
	t.Cleanup(func() {
		stop()
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return &world{t: t, e: e, d: d}
}

// checked adds somebody who can check the work of everybody, for scenarios in which work goes to
// places or people that would leave nobody to do that (leftover_test.go is about those).
func (w *world) checked() *world {
	w.t.Helper()
	w.exec(`INSERT INTO person (id, name, login, status) VALUES ('per-far', 'Dewi Pengawas', 'dewi', 'active')`)
	w.exec(`INSERT INTO role (id, name, reach, status) VALUES ('role-far', 'Pengawas', 'all', 'active')`)
	w.exec(`INSERT INTO role_right (id, role_id, feature_id, can_approve) VALUES ('rr-far', 'role-far', 'ftr-check', true)`)
	w.exec(`INSERT INTO role_grant (id, reaches, reason, start_date, person_id, role_id) VALUES ('grt-far', 'everything', 'Uji', '2026-01-01', 'per-far', 'role-far')`)
	return w
}

type byHeader struct{ d runtime.Deps }

func (v byHeader) Verify(r *http.Request) (*auth.Principal, error) {
	dir := directory(v.d.DB)
	p, err := dir.ByLogin(r.Context(), r.Header.Get("X-Login"))
	if err != nil {
		panic(err) // not somebody unknown: a fault of the test
	}
	if p == nil || !p.Active {
		return nil, auth.ErrUnauthenticated
	}
	return dir.Principal(r.Context(), p)
}

// do sends a request as login; headers are pairs.
func (w *world) do(login, method, path, body string, headers ...string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, base+path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if login != "" {
		req.Header.Set("X-Login", login)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	w.e.ServeHTTP(rec, req)
	return rec
}

// want sends a request, checks the status and returns the answer as JSON (an object,
// or a list under "list").
func (w *world) want(status int, login, method, path, body string, headers ...string) map[string]any {
	w.t.Helper()
	rec := w.do(login, method, path, body, headers...)
	if rec.Code != status {
		w.t.Fatalf("%s %s as %s: %d, wanted %d: %s", method, path, login, rec.Code, status, rec.Body)
	}
	return object(rec)
}

func object(rec *httptest.ResponseRecorder) map[string]any {
	var v any
	_ = json.Unmarshal(rec.Body.Bytes(), &v)
	if list, ok := v.([]any); ok {
		return map[string]any{"list": list}
	}
	m, _ := v.(map[string]any)
	return m
}

// ids are the ids of a list of records.
func ids(answer map[string]any) string {
	var out []string
	list, _ := answer["list"].([]any)
	for _, r := range list {
		id, _ := r.(map[string]any)["id"].(string)
		out = append(out, id)
	}
	return strings.Join(out, " ")
}

// at reads a value inside an answer: "round.number", "errors.0.path".
func at(v any, path string) any {
	for _, key := range strings.Split(path, ".") {
		switch x := v.(type) {
		case map[string]any:
			v = x[key]
		case []any:
			i := 0
			for _, c := range key {
				i = i*10 + int(c-'0')
			}
			if i >= len(x) {
				return nil
			}
			v = x[i]
		default:
			return nil
		}
	}
	return v
}

// atOnce runs n requests at the same moment and returns their answers.
func atOnce(n int, send func(i int) *httptest.ResponseRecorder) []*httptest.ResponseRecorder {
	out := make([]*httptest.ResponseRecorder, n)
	begin := make(chan struct{})
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-begin
			out[i] = send(i)
		}()
	}
	close(begin)
	wg.Wait()
	return out
}

// exec changes something behind the back of the service.
func (w *world) exec(sql string, args ...any) {
	w.t.Helper()
	if err := w.d.DB.Exec(sql, args...).Error; err != nil {
		w.t.Fatal(err)
	}
}

// count runs a query that gives one number.
func (w *world) count(sql string, args ...any) int64 {
	w.t.Helper()
	var n int64
	if err := w.d.DB.Raw(sql, args...).Scan(&n).Error; err != nil {
		w.t.Fatal(err)
	}
	return n
}
