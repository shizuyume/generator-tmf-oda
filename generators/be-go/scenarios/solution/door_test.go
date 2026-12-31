//go:build integration

package app

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"example.com/golden/demo/internal/platform/config"
	"example.com/golden/demo/internal/platform/entry"
	"example.com/golden/demo/internal/platform/oidc/oidctest"
)

// The front door: people know one address, whatever runs where. Every story here is told twice, with
// everything in one process and with three of them, and has to end the same way.

const (
	peoplesPath = "/tmf-api/siteInspection/v1"
	sharesPath  = "/tmf-api/revenueSharingAlgorithmManagement/v5"
	password    = "a-password-for-everybody"
)

// house is the application as people see it.
type house struct {
	t     *testing.T
	url   string
	procs map[string]*proc // by what they serve
	mu    sync.Mutex
	log   bytes.Buffer
}

func (h *house) Write(b []byte) (int, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.log.Write(b)
}

// inBothShapes tells a story twice.
func inBothShapes(t *testing.T, more map[string]string, story func(t *testing.T, h *house)) {
	t.Run("one process", func(t *testing.T) { story(t, build(t, false, more)) })
	t.Run("three processes", func(t *testing.T) { story(t, build(t, true, more)) })
}

func build(t *testing.T, apart bool, more map[string]string) *house {
	t.Helper()
	empty(t)
	h := &house{t: t, procs: map[string]*proc{}}
	portal := t.TempDir()
	if err := os.WriteFile(filepath.Join(portal, "index.html"), []byte("<title>Portal</title>"), 0o600); err != nil {
		t.Fatal(err)
	}
	front := freePort(t)
	h.url = "http://127.0.0.1:" + strconv.Itoa(front)
	env := map[string]string{"AUTH_MODE": "password", "SESSION_COOKIE_SECURE": "false", "SEED_PASSWORD": password, "PORTAL_DIR": portal, "PUBLIC_URL": h.url, "LOG_LEVEL": "info"}
	for k, v := range more {
		env[k] = v
	}
	all := processOf(t, "all", "", front, env)
	quiet := slog.New(slog.DiscardHandler)
	if err := migrateUp(all); err != nil {
		t.Fatal(err)
	}
	if err := runSeed(context.Background(), all, quiet, true); err != nil {
		t.Fatal(err)
	}
	if !apart {
		h.procs["all"] = h.start(all, serve)
		return h
	}
	const rest = "share,split,buy,depot,note"
	at, away := freePort(t), freePort(t)
	peers := func(names string, port int) string {
		var out []string
		for _, name := range strings.Split(names, ",") {
			out = append(out, name+"=http://127.0.0.1:"+strconv.Itoa(port))
		}
		return strings.Join(out, ",")
	}
	with := func(other map[string]string) map[string]string {
		out := map[string]string{"TRUSTED_PROXIES": "127.0.0.1"}
		for k, v := range env {
			out[k] = v
		}
		for k, v := range other {
			out[k] = v
		}
		return out
	}
	h.procs["check"] = h.start(processOf(t, "people", "check", at, with(map[string]string{"PEERS": peers(rest, away)})), serve)
	h.procs["rest"] = h.start(processOf(t, "rest", rest, away, with(map[string]string{"PEERS": peers("check", at), "AUTH_MODE": "entry"})), serve)
	settings := settingsOf(t, "door", "", front)
	for k, v := range with(map[string]string{"PEERS": peers("check", at) + "," + peers(rest, away), "AUTH_MODE": "", "DATABASE_URL": "", "MIGRATE_DATABASE_URL": "", "API_KEY": ""}) {
		settings[k] = v // it keeps nothing, and gets no database
	}
	h.procs["door"] = h.start(loaded(t, "bff", settings), runDoor)
	return h
}

// start runs a process of the application until the test ends.
func (h *house) start(cfg *config.Config, run func(context.Context, *config.Config, *slog.Logger) error) *proc {
	h.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- run(ctx, cfg, slog.New(slog.NewTextHandler(h, nil))) }()
	p := &proc{url: "http://127.0.0.1:" + strconv.Itoa(cfg.Port)}
	var once sync.Once
	p.stop = func() {
		once.Do(func() {
			cancel()
			if err := <-done; err != nil {
				h.t.Errorf("%s: %v", cfg.ServiceName, err)
			}
		})
	}
	h.t.Cleanup(p.stop)
	eventually(h.t, cfg.ServiceName+" is ready", func() bool {
		resp, err := http.Get(p.url + "/ready")
		if err != nil {
			return false
		}
		_ = resp.Body.Close()
		return resp.StatusCode == http.StatusOK
	})
	return p
}

// visitor is a browser: it keeps cookies, and all that was ever said to it.
type visitor struct {
	*http.Client
	h    *house
	mu   sync.Mutex
	seen bytes.Buffer
}

func (h *house) visitor() *visitor {
	jar, _ := cookiejar.New(nil)
	v := &visitor{h: h}
	v.Client = &http.Client{Jar: jar, Transport: v}
	return v
}

func (v *visitor) RoundTrip(r *http.Request) (*http.Response, error) {
	res, err := http.DefaultTransport.RoundTrip(r)
	if err != nil {
		return nil, err
	}
	body, err := io.ReadAll(res.Body)
	_ = res.Body.Close()
	res.Body = io.NopCloser(bytes.NewReader(body))
	v.mu.Lock()
	defer v.mu.Unlock()
	_ = res.Header.Write(&v.seen)
	v.seen.Write(body)
	return res, err
}

// ask sends a request; headers are pairs. It gives the answer as JSON, a list as "list", anything else as "text".
func (v *visitor) ask(method, path, body string, headers ...string) (int, map[string]any, http.Header) {
	v.h.t.Helper()
	r, err := http.NewRequest(method, v.h.url+path, strings.NewReader(body))
	if err != nil {
		v.h.t.Fatal(err)
	}
	if body != "" {
		r.Header.Set("Content-Type", "application/json")
	}
	for i := 0; i+1 < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	res, err := v.Do(r)
	if err != nil {
		v.h.t.Fatal(err)
	}
	defer res.Body.Close()
	text, _ := io.ReadAll(res.Body)
	var out any
	if json.Unmarshal(text, &out) != nil {
		return res.StatusCode, map[string]any{"text": string(text)}, res.Header
	}
	if list, ok := out.([]any); ok {
		return res.StatusCode, map[string]any{"list": list}, res.Header
	}
	m, _ := out.(map[string]any)
	return res.StatusCode, m, res.Header
}

func (v *visitor) want(status int, method, path, body string, headers ...string) map[string]any {
	v.h.t.Helper()
	got, out, _ := v.ask(method, path, body, headers...)
	if got != status {
		v.h.t.Fatalf("%s %s: got %d %v, want %d", method, path, got, out, status)
	}
	return out
}

func (v *visitor) signIn(login string) *visitor {
	v.h.t.Helper()
	v.want(200, "POST", peoplesPath+"/session", `{"login":"`+login+`","password":"`+password+`"}`)
	return v
}

func TestDoorIsTheOnlyAddress(t *testing.T) {
	inBothShapes(t, nil, func(t *testing.T, h *house) {
		v := h.visitor()
		// the portal, with its own headers
		status, page, header := v.ask("GET", "/order/ORD-1", "")
		if status != 200 || page["text"] != "<title>Portal</title>" || !strings.Contains(header.Get("Content-Security-Policy"), "script-src 'self'") || header.Get("Cache-Control") != "no-cache" {
			t.Errorf("got %d %v %v", status, page, header)
		}
		if got := v.want(200, "GET", "/bff/sign-in", ""); got["signIn"] != "password" {
			t.Errorf("got %v", got)
		}
		if got := v.want(401, "GET", peoplesPath+"/person", ""); got["problem"] != "session" {
			t.Errorf("got %v", got)
		}
		if got := v.want(401, "GET", sharesPath+"/partyRevSharingAlgorithm", ""); got["problem"] != "session" || got["@type"] != "Error" {
			t.Errorf("got %v", got)
		}
		v.signIn("ana")
		if got := v.want(200, "GET", peoplesPath+"/access", ""); got["name"] != "Ana Admin" || got["signIn"] != "password" {
			t.Errorf("got %v", got)
		}
		v.want(200, "GET", peoplesPath+"/person", "")
		v.want(404, "GET", "/tmf-api/nothing/v1/x", "")
		v.want(404, "GET", "/api/docs/nothing/openapi.yaml", "")
		if doc := v.want(200, "GET", "/api/docs/share/openapi.yaml", ""); !strings.Contains(doc["text"].(string), "openapi:") {
			t.Error("the document of a component is not there")
		}
		v.want(200, "GET", "/live", "")
		v.want(204, "DELETE", peoplesPath+"/session", "")
		v.want(401, "GET", peoplesPath+"/person", "")
	})
}

// What another site makes a browser do changes nothing, in no component; and no browser can say who it is.
func TestDoorKeepsForgeriesOut(t *testing.T) {
	inBothShapes(t, nil, func(t *testing.T, h *house) {
		v := h.visitor().signIn("ana")
		for _, path := range []string{peoplesPath + "/person", sharesPath + "/partyRevSharingAlgorithm", "/bff/do/anything"} {
			if got := v.want(403, "POST", path, `{}`, "Origin", "https://evil.example", "Sec-Fetch-Site", "cross-site"); got["problem"] != "cross-site" {
				t.Errorf("%s: got %v", path, got)
			}
		}
		// a token that is genuine: whoever has one is a process, and does not come this way
		r, _ := http.NewRequestWithContext(entry.Inside(context.Background()), "GET", h.url, nil)
		if err := entry.Sign(r, entry.Config{Application: application, Secret: secret}); err != nil {
			t.Fatal(err)
		}
		for _, path := range []string{peoplesPath + "/person", sharesPath + "/partyRevSharingAlgorithm"} {
			if got := h.visitor().want(401, "GET", path, "", "Authorization", r.Header.Get("Authorization"), "X-Forwarded-User", "ana"); got["problem"] != "session" {
				t.Errorf("%s: got %v", path, got)
			}
		}
		if text := v.seen.String() + h.log.String(); strings.Contains(text, "eyJ") {
			t.Error("a token was said to a browser, or is in the log")
		}
	})
}

func TestPartsThatAreAway(t *testing.T) {
	h := build(t, true, nil)
	v := h.visitor().signIn("ana")
	h.procs["rest"].stop()
	begin := time.Now()
	got := v.want(503, "GET", sharesPath+"/partyRevSharingAlgorithm", "")
	if took := time.Since(begin); got["problem"] != "component-down" || got["component"] != "share" || took > time.Second {
		t.Errorf("got %v after %v", got, took)
	}
	v.want(200, "GET", peoplesPath+"/person", "") // the others go on
	v.want(200, "GET", "/", "")
}

// A door that is asked to stop says so, and answers until nobody is sent to it any more.
func TestDoorStopsInTime(t *testing.T) {
	h := build(t, true, map[string]string{"SHUTDOWN_DELAY": "700ms"})
	v := h.visitor()
	stopped := make(chan struct{})
	go func() { h.procs["door"].stop(); close(stopped) }()
	eventually(t, "the door says that it stops", func() bool {
		code, _, _ := v.ask("GET", "/ready", "")
		return code == http.StatusServiceUnavailable
	})
	v.want(200, "GET", "/live", "")
	v.want(200, "GET", "/", "")
	v.want(401, "GET", peoplesPath+"/person", "")
	select {
	case <-stopped:
		t.Error("it stopped at once")
	default:
	}
	<-stopped
}

// People sign in at a provider that signs real tokens. The browser never sees one.
func TestSignInAtTheProvider(t *testing.T) {
	f := oidctest.New(t)
	f.Set(func() { f.ID, f.Login, f.Roles = "demo", "ana", []string{} })
	settings := map[string]string{"OIDC_ISSUER": f.Issuer(), "OIDC_CLIENT_ID": f.ID, "OIDC_CLIENT_SECRET": f.Secret}
	inBothShapes(t, settings, func(t *testing.T, h *house) {
		v := h.visitor()
		if got := v.want(200, "GET", "/bff/sign-in", ""); got["signIn"] != "oidc" || got["start"] != "/bff/login" {
			t.Errorf("got %v", got)
		}
		if got := v.want(200, "GET", "/bff/login?to=/order%3Fstate%3Dheld", ""); got["text"] != "<title>Portal</title>" {
			t.Errorf("got %v", got)
		}
		v.want(200, "GET", peoplesPath+"/person", "")
		if got := v.want(200, "GET", peoplesPath+"/access", ""); got["name"] != "Ana Admin" {
			t.Errorf("got %v", got)
		}
		for _, token := range f.Issued {
			if strings.Contains(v.seen.String(), token) || strings.Contains(h.log.String(), token) {
				t.Error("a token of the provider was said to the browser, or is in the log")
			}
		}
		before := f.GoingOn()
		v.want(204, "POST", "/bff/logout", "")
		if f.GoingOn() != before-1 {
			t.Error("the session at the provider goes on")
		}
		v.want(401, "GET", peoplesPath+"/person", "")
		// who is not one of the people here reads so
		f.Set(func() { f.Login = "tono" })
		if got := h.visitor().want(403, "GET", "/bff/login", ""); !strings.Contains(got["text"].(string), "Anda belum terdaftar") {
			t.Errorf("got %v", got)
		}
		f.Set(func() { f.Login = "ana" })
	})
}

// Browsers only reach the application on this computer, unless somebody says otherwise.
func TestListensHereOnly(t *testing.T) {
	where(t)
	processOf(t, "all", "", 4000, map[string]string{"AUTH_MODE": "password", "HOST": ""})
	cfg, err := config.Load("serve")
	if err != nil || cfg.Host != "127.0.0.1" {
		t.Errorf("without HOST it listens at %q, %v", cfg.Host, err)
	}
}
