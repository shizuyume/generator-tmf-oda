//go:build integration

package app

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"go.opentelemetry.io/otel"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"gorm.io/gorm"

	"example.com/tmf/inspection/internal/insp/person"
	"example.com/tmf/inspection/internal/platform/apperr"
	"example.com/tmf/inspection/internal/platform/auth"
	"example.com/tmf/inspection/internal/platform/observability"
	"example.com/tmf/inspection/internal/platform/runtime"
)

// browser is somebody who signs in, and keeps the cookie they get.
type browser struct {
	w      *world
	cookie string
}

// signInHere starts a world with the real sign-in, where everybody has seedPassword.
func signInHere(t *testing.T, env map[string]string) *world {
	t.Helper()
	w := start(t, nil, env)
	if n, err := w.d.Accounts.SetInitial(context.Background(), seedPassword); err != nil || n != 4 {
		t.Fatalf("%d people have a password: %v", n, err)
	}
	return w
}

func (b *browser) send(method, path, body string, headers ...string) *httptest.ResponseRecorder {
	if b.cookie != "" {
		headers = append(headers, "Cookie", "session="+b.cookie)
	}
	rec := b.w.do("", method, path, body, headers...)
	for _, c := range rec.Result().Cookies() {
		if b.cookie = c.Value; c.MaxAge < 0 {
			b.cookie = ""
		}
	}
	return rec
}

// want sends a request and checks the status and, when it is refused, the problem.
func (b *browser) want(status int, problem, method, path, body string, headers ...string) map[string]any {
	b.w.t.Helper()
	rec := b.send(method, path, body, headers...)
	got := object(rec)
	if name, _ := got["problem"].(string); rec.Code != status || name != problem {
		b.w.t.Fatalf("%s %s: %d %q, wanted %d %q: %s", method, path, rec.Code, name, status, problem, rec.Body)
	}
	return got
}

// nobody checks that a request is answered as if nobody had signed in.
func (b *browser) nobody(path string, headers ...string) {
	b.w.t.Helper()
	if rec := b.send("GET", path, "", headers...); rec.Code != 401 || object(rec)["problem"] != "session" {
		b.w.t.Fatalf("GET %s: %d, but nobody is signed in: %s", path, rec.Code, rec.Body)
	}
}

func words(login, password string) string {
	b, _ := json.Marshal(map[string]string{"login": login, "password": password})
	return string(b)
}

// signedIn is a browser in which login has signed in.
func (w *world) signedIn(login, password string) *browser {
	w.t.Helper()
	b := &browser{w: w}
	b.want(200, "", "POST", "/session", words(login, password))
	return b
}

// later lets time pass for everything that is kept about signing in.
func (w *world) later(d time.Duration) {
	w.t.Helper()
	s := d.Seconds()
	w.exec(`UPDATE account_session SET created_at = created_at - make_interval(secs => ?), seen_at = seen_at - make_interval(secs => ?), ends_at = ends_at - make_interval(secs => ?)`, s, s, s)
	w.exec(`UPDATE account_attempt SET last_at = last_at - make_interval(secs => ?)`, s)
	w.exec(`UPDATE account_password SET expires_at = expires_at - make_interval(secs => ?)`, s)
}

func TestSessionSignInAndOut(t *testing.T) {
	w := signInHere(t, nil)
	b := &browser{w: w}
	b.nobody("/access")
	b.want(400, "", "POST", "/session", `{"login":"ana"}`)

	rec := b.send("POST", "/session", words("  ANA ", seedPassword))
	first := object(rec)
	if rec.Code != 200 || at(first, "subject") != "per-admin" || at(first, "name") != "Ana Admin" || at(first, "signIn") != "password" ||
		at(first, "user.login") != "ana" || at(first, "user.id") != "per-admin" || at(first, "roles.0") != "Administrator" || at(first, "mustChangePassword") != false {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if list, _ := at(first, "permissions.person").([]any); !strings.Contains(fmt.Sprint(list), "resetPassword") {
		t.Errorf("permissions: %v", list)
	}
	set := rec.Header().Get("Set-Cookie")
	for _, want := range []string{"session=", "Path=/", "HttpOnly", "Secure", "SameSite=Strict"} {
		if !strings.Contains(set, want) {
			t.Errorf("the cookie lacks %s: %s", want, set)
		}
	}
	if strings.Contains(set, "Domain") || strings.Contains(set, "Expires") || strings.Contains(set, "Max-Age") {
		t.Errorf("the cookie goes further than this browser: %s", set)
	}
	if n := w.count(`SELECT count(*) FROM account_session WHERE token = ?`, b.cookie); n != 0 || len(b.cookie) != 43 {
		t.Errorf("the token itself is in the database (%d), or short (%d)", n, len(b.cookie))
	}

	if again := b.want(200, "", "GET", "/access", ""); fmt.Sprint(at(again, "permissions")) != fmt.Sprint(at(first, "permissions")) || at(again, "user.name") != "Ana Admin" {
		t.Errorf("access: %v", again)
	}
	if me := b.want(200, "", "GET", "/me", ""); at(me, "user.login") != "ana" || at(me, "user.href") == nil || at(me, "grants.0.role") != "Administrator" {
		t.Errorf("me: %v", me)
	}
	if mine := w.signedIn("wawan", seedPassword).want(200, "", "GET", "/me", ""); at(mine, "user.id") != "per-work" || at(mine, "grants") == nil {
		t.Errorf("me: %v", mine)
	}

	// signing in once more ends the session this browser had
	old := browser{w: w, cookie: b.cookie}
	b.want(200, "", "POST", "/session", words("ana", seedPassword))
	old.nobody("/access")

	old = browser{w: w, cookie: b.cookie}
	if rec := b.send("DELETE", "/session", ""); rec.Code != 204 || b.cookie != "" || !strings.Contains(rec.Header().Get("Set-Cookie"), "Max-Age=0") {
		t.Fatalf("signing out: %d %v", rec.Code, rec.Header())
	}
	old.nobody("/access") // whoever has kept the cookie
	old.cookie = "made-up"
	old.nobody("/access")
}

func TestSessionCookieOverHTTP(t *testing.T) {
	w := signInHere(t, map[string]string{"SESSION_COOKIE_SECURE": "false"})
	if set := (&browser{w: w}).send("POST", "/session", words("ana", seedPassword)).Header().Get("Set-Cookie"); set == "" || strings.Contains(set, "Secure") {
		t.Fatalf("for development: %q", set)
	}
}

func TestSessionEnds(t *testing.T) {
	w := signInHere(t, map[string]string{"SESSION_IDLE": "10m", "SESSION_MAX": "25m"})
	left := func(b *browser) int {
		t.Helper()
		n, _ := at(b.want(200, "", "GET", "/access", ""), "expiresIn").(float64)
		return int(n)
	}
	near := func(got, want int) {
		t.Helper()
		if got > want || got < want-5 {
			t.Errorf("%d seconds left, not %d", got, want)
		}
	}
	b := w.signedIn("ana", seedPassword)
	near(left(b), 600)

	// what is promised is true although not every request is written down
	seen := func() string {
		var at time.Time
		if err := w.d.DB.Raw(`SELECT seen_at FROM account_session`).Scan(&at).Error; err != nil {
			t.Fatal(err)
		}
		return at.String()
	}
	before := seen()
	w.later(30 * time.Second)
	moved := seen()
	near(left(b), 570)
	if seen() != moved || moved == before {
		t.Error("every request is written to the database")
	}
	w.later(5 * time.Minute)
	near(left(b), 600) // every request goes on for SESSION_IDLE

	w.later(9 * time.Minute)
	near(left(b), 600)
	w.later(9 * time.Minute)
	near(left(b), 25*60-(30+5*60+18*60)) // but not beyond SESSION_MAX
	w.later(2 * time.Minute)
	b.nobody("/access")

	b = w.signedIn("ana", seedPassword)
	w.later(9*time.Minute + 55*time.Second)
	b.want(200, "", "GET", "/access", "")
	w.later(10*time.Minute + time.Second)
	b.nobody("/access")

	// ended sessions do not pile up
	w.signedIn("ana", seedPassword)
	if n := w.count(`SELECT count(*) FROM account_session`); n != 1 {
		t.Errorf("%d sessions are kept", n)
	}
}

// Nobody can find out who has a login here.
func TestSessionSameAnswer(t *testing.T) {
	w := signInHere(t, nil)
	b := &browser{w: w}
	ask := func(login string) string {
		rec := b.send("POST", "/session", words(login, "not the password"))
		return fmt.Sprint(rec.Code, rec.Header().Get("Retry-After") != "", rec.Body)
	}
	for i := range 6 {
		known, unknown := ask("wawan"), ask("nobody")
		if known != unknown {
			t.Errorf("attempt %d: %s, but %s", i+1, known, unknown)
		}
		if want := map[bool]string{true: `"credentials"`, false: `"locked"`}[i < 5]; !strings.Contains(known, want) {
			t.Errorf("attempt %d: %s", i+1, known)
		}
	}
	// somebody without a password, too
	w.exec(`DELETE FROM account_password WHERE person = 'per-other'`)
	if got := ask("oki"); !strings.Contains(got, `"credentials"`) {
		t.Error(got)
	}
	// and it takes as long: the hash is what costs the time
	took := func(login string) time.Duration {
		best := time.Hour
		for range 5 {
			w.exec(`DELETE FROM account_attempt`)
			from := time.Now()
			ask(login)
			best = min(best, time.Since(from))
		}
		return best
	}
	if known, unknown := took("wawan"), took("nobody"); unknown < known/2 || known < unknown/2 {
		t.Errorf("a login somebody has takes %v, another %v", known, unknown)
	}
}

func TestSessionLock(t *testing.T) {
	w := signInHere(t, map[string]string{"LOGIN_LOCK": "10m"})
	b := &browser{w: w}
	for _, login := range []string{"wawan", "WAWAN", " wawan", "wawan ", "Wawan"} { // one login
		b.want(401, "credentials", "POST", "/session", words(login, "guess"))
	}
	rec := b.send("POST", "/session", words("wawan", seedPassword))
	wait, _ := strconv.Atoi(rec.Header().Get("Retry-After"))
	if rec.Code != 429 || at(object(rec), "problem") != "locked" || wait < 590 || wait > 600 {
		t.Fatalf("the sixth attempt, with the right password: %d, wait %d: %s", rec.Code, wait, rec.Body)
	}
	b.want(200, "", "POST", "/session", words("oki", seedPassword)) // it is about one login
	w.later(9 * time.Minute)
	b.want(429, "locked", "POST", "/session", words("wawan", seedPassword)) // asking does not make it longer
	w.later(time.Minute + time.Second)
	b.want(200, "", "POST", "/session", words("wawan", seedPassword))

	// a success starts the count anew
	for range 3 {
		for range 4 {
			b.want(401, "credentials", "POST", "/session", words("wawan", "guess"))
		}
		b.want(200, "", "POST", "/session", words("wawan", seedPassword))
	}
	if n := w.count(`SELECT count(*) FROM account_attempt`); n != 0 {
		t.Errorf("%d attempts are kept", n)
	}
	// old ones go, whoever's they are
	b.want(401, "credentials", "POST", "/session", words("somebody", "guess"))
	w.later(11 * time.Minute)
	b.want(401, "credentials", "POST", "/session", words("somebody else", "guess"))
	if n := w.count(`SELECT count(*) FROM account_attempt`); n != 1 {
		t.Errorf("%d attempts are kept", n)
	}
}

// Guessing in parallel gives no more tries than one after the other.
func TestSessionParallelGuesses(t *testing.T) {
	w := signInHere(t, nil)
	for _, login := range []string{"wawan", "nobody"} {
		codes := map[int]int{}
		for _, rec := range atOnce(20, func(i int) *httptest.ResponseRecorder {
			return w.do("", "POST", "/session", words(login, fmt.Sprint("guess ", i)))
		}) {
			codes[rec.Code]++
		}
		if codes[401] != 5 || codes[429] != 15 {
			t.Errorf("%s: %v", login, codes)
		}
	}
}

func TestSessionInactive(t *testing.T) {
	w := signInHere(t, nil)
	b := w.signedIn("wawan", seedPassword)
	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-work'`)
	other := &browser{w: w}
	other.want(401, "credentials", "POST", "/session", words("wawan", "guess")) // nothing is said to who does not know the password
	other.want(403, "inactive", "POST", "/session", words("wawan", seedPassword))
	b.nobody("/access")
	w.exec(`UPDATE person SET status = 'active' WHERE id = 'per-work'`)
	b.nobody("/access") // the session does not come back
	b.want(200, "", "POST", "/session", words("wawan", seedPassword))
	w.exec(`UPDATE person SET deleted_at = now() WHERE id = 'per-work'`)
	b.nobody("/access")
	b.want(401, "credentials", "POST", "/session", words("wawan", seedPassword))
}

// The sessions of somebody who is deactivated end with that, so activating them again does
// not bring one back, although nobody has used it in between.
func TestSessionDeactivated(t *testing.T) {
	w := signInHere(t, nil)
	ana, here, there := w.signedIn("ana", seedPassword), w.signedIn("wawan", seedPassword), w.signedIn("wawan", seedPassword)
	oki := w.signedIn("oki", seedPassword)
	ana.want(200, "", "POST", "/person/per-work/deactivate", `{"statusReason":"Perangkat hilang"}`)
	if n := w.count(`SELECT count(*) FROM account_session WHERE person = 'per-work'`); n != 0 {
		t.Errorf("%d sessions are kept", n)
	}
	ana.want(200, "", "POST", "/person/per-work/activate", "")
	here.nobody("/access")
	there.nobody("/access")
	here.want(200, "", "POST", "/session", words("wawan", seedPassword))
	ana.want(200, "", "PATCH", "/person/per-work", `{"name":"Wawan"}`) // that is another matter
	here.want(200, "", "GET", "/access", "")
	oki.want(200, "", "GET", "/access", "")

	// one from before there was this rule ends when they are activated
	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-work'`)
	ana.want(200, "", "POST", "/person/per-work/activate", "")
	here.nobody("/access")

	// a step that does not happen ends nothing
	ana.want(403, "own-access", "POST", "/person/per-admin/deactivate", `{"statusReason":"x"}`)
	ana.want(200, "", "GET", "/access", "")

	// deleting is not in the API of the test domain, but the rule is
	if err := person.NewService(w.d).Delete(context.Background(), "per-other", nil); err != nil {
		t.Fatal(err)
	}
	w.exec(`UPDATE person SET deleted_at = NULL WHERE id = 'per-other'`)
	oki.nobody("/access")
}

func TestSessionTemporaryPassword(t *testing.T) {
	w := signInHere(t, map[string]string{"TEMPORARY_PASSWORD_FOR": "2h"})
	ana, wawan := w.signedIn("ana", seedPassword), w.signedIn("wawan", seedPassword)
	for range 5 {
		(&browser{w: w}).want(401, "credentials", "POST", "/session", words("wawan", "guess"))
	}
	wawan.want(403, "", "POST", "/person/per-other/resetPassword", "")
	ana.want(404, "", "POST", "/person/nobody/resetPassword", "")

	got := ana.want(200, "", "POST", "/person/per-work/resetPassword", "")
	password, _ := got["password"].(string)
	until, _ := time.Parse(time.RFC3339, fmt.Sprint(got["expiresAt"]))
	if len(password) < 14 || strings.ContainsAny(password, "0O1lI") || time.Until(until) > 2*time.Hour || time.Until(until) < 119*time.Minute {
		t.Fatalf("%v", got)
	}
	wawan.nobody("/access") // whoever was signed in no longer is
	wawan.want(401, "credentials", "POST", "/session", words("wawan", seedPassword))
	if again := ana.want(200, "", "POST", "/person/per-work/resetPassword", ""); again["password"] == password {
		t.Error("the same password twice")
	} else {
		password, _ = again["password"].(string)
	}

	// the login does not have to wait any more, and only the password can be changed
	first := wawan.want(200, "", "POST", "/session", words("wawan", password))
	if first["mustChangePassword"] != true || wawan.want(200, "", "GET", "/access", "")["mustChangePassword"] != true {
		t.Errorf("%v", first)
	}
	for _, r := range w.e.Routes() {
		path, ours := strings.CutPrefix(r.Path, base)
		if !ours || path == "/access" || path == "/session" || path == "/session/password" {
			continue
		}
		wawan.want(403, "password-change", r.Method, strings.ReplaceAll(path, ":", "x"), "")
	}
	wawan.want(204, "", "DELETE", "/session", "")
	wawan.want(200, "", "POST", "/session", words("wawan", password))
	wawan.want(204, "", "PUT", "/session/password", `{"current":"`+password+`","password":"a new one of my own"}`)
	if wawan.want(200, "", "GET", "/access", "")["mustChangePassword"] != false {
		t.Error("it is changed")
	}
	wawan.want(200, "", "GET", "/me", "")
	wawan.want(401, "credentials", "POST", "/session", words("wawan", password))
	wawan.want(200, "", "POST", "/session", words("wawan", "a new one of my own"))

	// it does not work for ever
	password, _ = ana.want(200, "", "POST", "/person/per-work/resetPassword", "")["password"].(string)
	w.later(119 * time.Minute)
	wawan.want(200, "", "POST", "/session", words("wawan", password))
	w.later(2 * time.Minute)
	wawan.want(403, "temporary-expired", "POST", "/session", words("wawan", password))
	wawan.want(401, "credentials", "POST", "/session", words("wawan", "guess"))

	ana = w.signedIn("ana", seedPassword)
	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-work'`)
	ana.want(409, "status", "POST", "/person/per-work/resetPassword", "")

	// that it was done is written down, but not the password
	for _, table := range []string{"account_password", "audit_entry", "audit_entry_change", "outbox"} {
		if n := w.count(`SELECT count(*) FROM `+table+` x WHERE x::text LIKE ?`, "%"+password+"%"); n != 0 {
			t.Errorf("the password is in %s", table)
		}
	}
}

// Whoever signs in with the old password while it is being reset does not stay signed in.
func TestSessionResetMeanwhile(t *testing.T) {
	w := signInHere(t, nil)
	ctx := context.Background()
	given, err := w.d.Accounts.NewTemporary(ctx)
	if err != nil {
		t.Fatal(err)
	}
	wawan, err := directory(w.d.DB).ByLogin(ctx, "wawan")
	if err != nil {
		t.Fatal(err)
	}
	b, answer := &browser{w: w}, make(chan int, 1)
	err = w.d.DB.Transaction(func(tx *gorm.DB) error {
		if err := w.d.Accounts.Reset(ctx, tx, wawan, given, "per-admin"); err != nil {
			return err
		}
		go func() { answer <- b.send("POST", "/session", words("wawan", seedPassword)).Code }()
		time.Sleep(500 * time.Millisecond)
		return nil
	})
	if code := <-answer; err != nil || code != 401 || w.count(`SELECT count(*) FROM account_session`) != 0 {
		t.Fatalf("%v: signed in with %d", err, code)
	}
}

func TestSessionPasswordChange(t *testing.T) {
	w := signInHere(t, nil)
	here, there := w.signedIn("wawan", seedPassword), w.signedIn("wawan", seedPassword)
	other := w.signedIn("oki", seedPassword)
	change := func(current, next string) string {
		b, _ := json.Marshal(map[string]string{"current": current, "password": next})
		return string(b)
	}
	here.want(401, "credentials", "PUT", "/session/password", change("guess", "long enough for that"))
	for next, why := range map[string]string{
		"short pw1":              "min-length",
		"рус скій9":              "min-length", // characters are counted, not bytes
		seedPassword:             "same",
		strings.Repeat("x", 129): "max-length",
	} {
		if got := here.want(400, "password-weak", "PUT", "/session/password", change(seedPassword, next)); at(got, "errors.0.code") != why || at(got, "errors.0.path") != "password" {
			t.Errorf("%q: %v", next, got)
		}
	}
	w.exec(`UPDATE person SET login = 'wawan.petugas' WHERE id = 'per-work'`)
	if got := here.want(400, "password-weak", "PUT", "/session/password", change(seedPassword, " Wawan.PETUGAS ")); at(got, "errors.0.code") != "login" {
		t.Errorf("the login: %v", got)
	}
	here.want(400, "", "PUT", "/session/password", `{"password":"long enough for that"}`)

	before := *here
	here.want(204, "", "PUT", "/session/password", change(seedPassword, strings.Repeat("ü", 128)))
	if here.cookie == before.cookie {
		t.Error("the session goes on with the same token")
	}
	here.want(200, "", "GET", "/me", "")
	before.nobody("/me")
	there.nobody("/me")
	other.want(200, "", "GET", "/me", "")
	there.want(401, "credentials", "POST", "/session", words("wawan.petugas", seedPassword))

	// trying out the current password is guessing, too
	for range 4 {
		here.want(401, "credentials", "PUT", "/session/password", change("guess", "long enough for that"))
	}
	here.want(429, "locked", "PUT", "/session/password", change(strings.Repeat("ü", 128), "long enough for that"))
	there.want(429, "locked", "POST", "/session", words("wawan.petugas", strings.Repeat("ü", 128)))
	here.want(200, "", "GET", "/me", "")
}

func TestSessionCrossSite(t *testing.T) {
	w := signInHere(t, map[string]string{"CORS_ORIGINS": "https://Portal.example.com", "CORS_CREDENTIALS": "true"})
	b := &browser{w: w}
	b.want(403, "cross-site", "POST", "/session", words("ana", seedPassword), "Sec-Fetch-Site", "cross-site", "Origin", "https://evil.example.org")
	if b.cookie != "" {
		t.Fatal("signed in from another site")
	}
	b.want(200, "", "POST", "/session", words("ana", seedPassword), "Sec-Fetch-Site", "same-origin")
	for _, headers := range [][]string{
		{"Sec-Fetch-Site", "cross-site", "Origin", "https://evil.example.org"},
		{"Sec-Fetch-Site", "same-site", "Origin", "https://wiki.example.com"},
		{"Origin", "https://evil.example.org"}, // an older browser
		{"Origin", "null"},
	} {
		for _, r := range []struct{ method, path, body string }{
			{"PATCH", "/person/per-work", `{"name":"Changed"}`}, {"POST", "/region", `{"name":"New"}`}, {"DELETE", "/region/reg-east", ""},
			{"DELETE", "/session", ""}, {"PUT", "/session/password", `{"current":"x","password":"y"}`}, {"PUT", "/me/photo", "x"}, {"POST", "/person/per-work/resetPassword", ""},
		} {
			b.want(403, "cross-site", r.method, r.path, r.body, headers...)
		}
		b.want(200, "", "GET", "/me", "", headers...) // reading is up to CORS
	}
	b.want(200, "", "PATCH", "/person/per-work", `{"name":"From here"}`, "Sec-Fetch-Site", "same-origin")
	b.want(200, "", "PATCH", "/person/per-work", `{"name":"From the portal"}`, "Sec-Fetch-Site", "same-site", "Origin", "https://portal.example.com")
	b.want(200, "", "PATCH", "/person/per-work", `{"name":"From a program"}`)
}

// With AUTH_MODE=jwt a gateway signs people in: its token says who it is, and what they may
// do is still kept here.
func TestSessionAtTheGateway(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	b64 := base64.RawURLEncoding.EncodeToString
	idp := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(rw).Encode(map[string]any{"keys": []map[string]string{{"kty": "RSA", "kid": "k", "alg": "RS256", "use": "sig",
			"n": b64(key.N.Bytes()), "e": b64(big.NewInt(int64(key.E)).Bytes())}}})
	}))
	t.Cleanup(idp.Close)
	ctx, stop := context.WithCancel(context.Background())
	t.Cleanup(stop)
	w := start(t, func(d runtime.Deps) auth.Verifier {
		v, err := verifier(ctx, d.Config, d.Accounts)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}, map[string]string{"AUTH_MODE": "jwt", "JWT_JWKS_URL": idp.URL, "JWT_ISSUER": "https://idp.example.com", "JWT_AUDIENCE": "insp", "JWT_LOGIN_CLAIM": "account"})
	as := func(claims jwt.MapClaims) []string {
		all := jwt.MapClaims{"iss": "https://idp.example.com", "aud": "insp", "sub": "f3b1", "exp": time.Now().Add(time.Hour).Unix(),
			"roles": []string{"*"}, "permissions": []string{"*"}, "scope": "insp:*:*"} // none of this counts here
		maps.Copy(all, claims)
		token := jwt.NewWithClaims(jwt.SigningMethodRS256, all)
		token.Header["kid"] = "k"
		signed, err := token.SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return []string{"Authorization", "Bearer " + signed}
	}
	b := &browser{w: w}
	got := b.want(200, "", "GET", "/access", "", as(jwt.MapClaims{"account": "Wawan"})...)
	if at(got, "subject") != "per-work" || at(got, "user.login") != "wawan" || at(got, "signIn") != "" || got["expiresIn"] != nil {
		t.Errorf("%v", got)
	}
	b.want(200, "", "GET", "/me", "", as(jwt.MapClaims{"account": "wawan"})...)
	b.want(403, "", "PATCH", "/person/per-other", `{"name":"Changed"}`, as(jwt.MapClaims{"account": "wawan"})...)
	b.want(200, "", "PATCH", "/person/per-other", `{"name":"Changed"}`, as(jwt.MapClaims{"account": "ana"})...)
	b.want(403, "cross-site", "PATCH", "/person/per-other", `{"name":"Changed"}`, append(as(jwt.MapClaims{"account": "ana"}), "Sec-Fetch-Site", "cross-site")...)

	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-other'`)
	for _, claims := range []jwt.MapClaims{{"account": "nobody"}, {"account": "oki"}, {"account": ""}, {"account": 7}, {}, {"preferred_username": "ana"}, {"account": "ana", "exp": time.Now().Add(-time.Hour).Unix()}} {
		b.nobody("/access", as(claims)...)
	}
	// nobody signs in here
	b.want(404, "", "POST", "/session", words("ana", seedPassword))
	b.want(403, "", "PUT", "/session/password", `{"current":"a","password":"b"}`, as(jwt.MapClaims{"account": "ana"})...)
	b.want(403, "", "DELETE", "/session", "", as(jwt.MapClaims{"account": "ana"})...)
}

// A system is not one of the people.
func TestSessionOfASystem(t *testing.T) {
	w := start(t, func(runtime.Deps) auth.Verifier { return auth.NewNone() }, map[string]string{"AUTH_MODE": "none"})
	b := &browser{w: w}
	got := b.want(200, "", "GET", "/access", "")
	if at(got, "subject") != "anonymous" || at(got, "signIn") != "" || got["user"] != nil || got["expiresIn"] != nil || len(got["permissions"].(map[string]any)) < 20 {
		t.Errorf("%v", got)
	}
	b.want(404, "", "GET", "/me", "")
	b.want(403, "", "PUT", "/me/photo", "x")
	b.want(403, "", "DELETE", "/session", "")
}

// The command `accounts reset <login>`, for the first administrator.
func TestSessionResetCommand(t *testing.T) {
	w := start(t, nil, nil)
	ctx := context.Background()
	b := &browser{w: w}
	b.want(401, "credentials", "POST", "/session", words("ana", seedPassword)) // nobody has a password yet
	password, until, err := w.d.Accounts.ResetLogin(ctx, " Ana ")
	if err != nil || time.Until(until) < 23*time.Hour {
		t.Fatal(password, until, err)
	}
	if got := b.want(200, "", "POST", "/session", words("ana", password)); got["mustChangePassword"] != true {
		t.Errorf("%v", got)
	}
	w.exec(`UPDATE person SET status = 'inactive' WHERE id = 'per-work'`)
	for _, login := range []string{"nobody", "wawan"} {
		if password, _, err := w.d.Accounts.ResetLogin(ctx, login); err == nil || password != "" {
			t.Errorf("%s got a password", login)
		}
	}
}

// What is secret stays out of the log and the traces, also when the database fails.
func TestSessionSecretsStayOutOfTheLog(t *testing.T) {
	spans, untraced := tracetest.NewInMemoryExporter(), otel.GetTracerProvider()
	otel.SetTracerProvider(sdktrace.NewTracerProvider(sdktrace.WithSyncer(spans)))
	t.Cleanup(func() { otel.SetTracerProvider(untraced) })
	log, err := os.Create(filepath.Join(t.TempDir(), "log"))
	if err != nil {
		t.Fatal(err)
	}
	stdout, failures := os.Stdout, apperr.Logger
	os.Stdout = log
	apperr.Logger = observability.NewLogger("debug", "json")
	t.Cleanup(func() { apperr.Logger = failures })
	w := signInHere(t, map[string]string{"LOG_LEVEL": "debug"})
	os.Stdout = stdout
	var secrets []string
	keep := func(b *browser) {
		sum := sha256.Sum256([]byte(b.cookie))
		secrets = append(secrets, b.cookie, hex.EncodeToString(sum[:]))
	}
	ana, wawan := w.signedIn("ana", seedPassword), w.signedIn("wawan", seedPassword)
	keep(ana)
	keep(wawan)
	given, _ := ana.want(200, "", "POST", "/person/per-work/resetPassword", "")["password"].(string)
	wawan.want(401, "credentials", "POST", "/session", words("wawan", "a wrong guess"), "X-Request-ID", "the-guess")
	wawan.want(200, "", "POST", "/session", words("wawan", given))
	keep(wawan)
	wawan.want(204, "", "PUT", "/session/password", `{"current":"`+given+`","password":"a new one of my own"}`)
	keep(wawan)
	var hashes []string
	if err := w.d.DB.Raw(`SELECT hash FROM account_password`).Scan(&hashes).Error; err != nil {
		t.Fatal(err)
	}
	w.exec(`ALTER TABLE account_session RENAME TO away`)
	if rec := wawan.send("GET", "/access", ""); rec.Code != 503 {
		t.Errorf("while nobody can tell who is signed in: %d %s", rec.Code, rec.Body)
	}
	ana.send("POST", "/session", words("ana", seedPassword))
	w.exec(`ALTER TABLE away RENAME TO account_session`)
	ana.want(401, "credentials", "POST", "/session", words("typed into the wrong field", "x"))

	text, err := os.ReadFile(log.Name())
	_ = log.Close()
	if err != nil || !strings.Contains(string(text), "query failed") || !strings.Contains(string(text), "request failed") {
		t.Fatalf("nothing failed: %v %s", err, text)
	}
	for _, line := range []string{`"msg":"signed in"`, `"msg":"sign-in refused","login":"wawan","person":"per-work","reason":"credentials","request_id":"the-guess"`} {
		if !strings.Contains(string(text), line) {
			t.Errorf("the log lacks %s", line)
		}
	}
	traces := fmt.Sprintf("%+v", spans.GetSpans())
	if !strings.Contains(traces, `INSERT INTO \"account_session\"`) {
		t.Error("the traces lack the statements")
	}
	for _, secret := range slices.Concat(secrets, hashes, []string{seedPassword, given, "a wrong guess", "typed into the wrong field", "a new one of my own", "$argon2id$"}) {
		if strings.Contains(string(text), secret) || strings.Contains(traces, secret) {
			t.Errorf("%q is in the log or in a trace", secret)
		}
	}
}

func TestSessionHasPassword(t *testing.T) {
	w := signInHere(t, nil)
	ana, wawan := w.signedIn("ana", seedPassword), w.signedIn("wawan", seedPassword)
	wawan.want(403, "", "GET", "/person/per-other/password", "")
	ana.want(404, "", "GET", "/person/nobody/password", "")
	has := func(id string) any { return ana.want(200, "", "GET", "/person/"+id+"/password", "")["set"] }
	fresh, _ := ana.want(201, "", "POST", "/person", `{"name":"Baru","login":"baru"}`)["id"].(string)
	check(t, "somebody new", has(fresh), false)
	check(t, "somebody who signs in", has("per-work"), true)
	ana.want(200, "", "POST", "/person/"+fresh+"/resetPassword", "")
	check(t, "with a temporary one", has(fresh), true)
	w.exec(`UPDATE account_password SET expires_at = expires_at - interval '2 days'`)
	check(t, "once that is over", has(fresh), false)
	check(t, "one's own does not end", has("per-work"), true)
}
