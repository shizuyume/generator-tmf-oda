package account

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
	"example.com/tmf/jahra-talent-management-service/internal/platform/auth"
)

func init() { gin.SetMode(gin.TestMode) }

// fake is a directory of one person, ana.
type fake struct{ active bool }

func (f fake) ByLogin(_ context.Context, login string) (*Person, error) {
	if normal(login) != "ana" {
		return nil, nil
	}
	return &Person{ID: "p1", Login: "ana", Name: "Ana", Active: f.active}, nil
}
func (f fake) ByID(ctx context.Context, _ string) (*Person, error) { return f.ByLogin(ctx, "ana") }
func (f fake) Principal(_ context.Context, p *Person) (*auth.Principal, error) {
	return &auth.Principal{Subject: p.ID, Permissions: []string{"svc:thing:read"}}, nil
}
func (f fake) People(context.Context) ([]string, error) { return []string{"p1"}, nil }

func service() *Service {
	return New(nil, fake{active: true}, Config{Idle: time.Hour, Max: 2 * time.Hour, Secure: true, MaxFailures: 5, Lock: time.Minute, MinLength: 10, TemporaryFor: time.Hour}, slog.New(slog.DiscardHandler))
}

func TestHash(t *testing.T) {
	a, b := hash("correct horse"), hash("correct horse")
	if !regexp.MustCompile(`^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$`).MatchString(a) {
		t.Fatalf("not a PHC string with the parameters of OWASP: %s", a)
	}
	if a == b {
		t.Error("the same salt twice")
	}
	if !matches(a, "correct horse") || !matches(b, "correct horse") || matches(a, "correct horsf") || matches(a, "") {
		t.Error("it does not tell passwords apart")
	}
	// made by the reference implementation, with other parameters
	if other := "$argon2id$v=19$m=4096,t=4,p=4$c29tZXNhbHQ$FF25czqfTuQ+3zPFCb6WuTTVBaTvszxa"; !matches(other, "password") || matches(other, "passwore") {
		t.Error("hashes made with other parameters stay valid")
	}
	for _, broken := range []string{"", "x", "$argon2id$v=19$m=19456,t=2,p=1$$", "$argon2id$v=18" + a[len("$argon2id$v=19"):], "$argon2i" + a[len("$argon2id"):],
		"$argon2id$v=19$m=19456,t=0,p=0$c29tZXNhbHQ$FF25czqfTuQ+3zPFCb6WuTTVBaTvszxa", "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$!"} {
		if matches(broken, "") || matches(broken, "password") {
			t.Errorf("%q lets somebody in", broken)
		}
	}
}

// A flood of sign-ins waits instead of taking all the memory.
func TestHashesTakeTurns(t *testing.T) {
	s := service()
	if err := s.turns.Acquire(context.Background(), hashesAtOnce); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if _, err := s.hash(ctx, "x"); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("a new password: %v", err)
	}
	// there is no database here: whoever is waiting has not been counted
	if _, err := s.check(ctx, "ana", nil, "x"); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("signing in: %v", err)
	}
	s.turns.Release(hashesAtOnce)
	if _, err := s.hash(context.Background(), "x"); err != nil {
		t.Error(err)
	}
}

func TestReadablePasswords(t *testing.T) {
	seen := map[string]bool{}
	for range 1000 {
		p := readable()
		if !regexp.MustCompile(`^[a-hjkmnp-z2-9]{5}(-[a-hjkmnp-z2-9]{5}){2}$`).MatchString(p) || seen[p] {
			t.Fatalf("%q", p)
		}
		seen[p] = true
	}
}

func TestWeakPasswords(t *testing.T) {
	s := service()
	for _, x := range []struct{ next, code string }{
		{"long enough", ""},
		{"1234567890", ""},
		{"123456789", "min-length"},
		{"äöüäöüäöü", "min-length"},
		{strings.Repeat("ä", 128), ""},
		{strings.Repeat("x", 129), "max-length"},
		{"the current one", "same"},
		{" Ana@Example.COM ", "login"},
	} {
		err := s.weak(x.next, "the current one", "ana@example.com")
		if x.code == "" {
			if err != nil {
				t.Errorf("%q: %v", x.next, err)
			}
			continue
		}
		var e *apperr.Error
		if !errors.As(err, &e) || e.Status != 400 || e.Problem != "password-weak" || e.Details[0].Code != x.code {
			t.Errorf("%q: %v", x.next, err)
		}
	}
}

func TestOneLoginHoweverItIsWritten(t *testing.T) {
	for _, login := range []string{"Ana Maria", " ana maria ", "ANA  MARIA", "ana\tmaria"} {
		if normal(login) != "ana maria" {
			t.Errorf("%q is %q", login, normal(login))
		}
	}
}

func TestGate(t *testing.T) {
	s := service()
	s.Trust([]string{"https://Portal.example.com/", "*"})
	var me *Session
	e := gin.New()
	rg := e.Group("/api", func(c *gin.Context) {
		p := &auth.Principal{Subject: "p1"}
		if me != nil {
			p.Claims = map[string]any{claim: me}
		}
		c.Request = c.Request.WithContext(auth.NewContext(c.Request.Context(), p))
	}, s.Gate())
	ok := func(c *gin.Context) { c.String(http.StatusOK, "ok") }
	for _, path := range []string{"/access", "/session", "/session/password", "/me", "/thing", "/thing/:id", "/thing/:id/access"} {
		rg.Any(path, ok)
	}
	call := func(method, path string, headers ...string) string {
		r := httptest.NewRequest(method, "http://api.example.com/api"+path, nil)
		for i := 0; i < len(headers); i += 2 {
			r.Header.Set(headers[i], headers[i+1])
		}
		w := httptest.NewRecorder()
		e.ServeHTTP(w, r)
		return regexp.MustCompile(`^ok$|"problem":"([a-z-]+)"`).FindString(w.Body.String())
	}
	const refused, change = `"problem":"cross-site"`, `"problem":"password-change"`
	for _, x := range []struct {
		method  string
		headers []string
		want    string
	}{
		{"POST", nil, "ok"},
		{"POST", []string{"Sec-Fetch-Site", "same-origin"}, "ok"},
		{"POST", []string{"Origin", "http://api.example.com"}, "ok"},
		{"POST", []string{"Sec-Fetch-Site", "same-site", "Origin", "https://portal.example.com"}, "ok"},
		{"POST", []string{"Sec-Fetch-Site", "cross-site", "Origin", "https://evil.example.org"}, refused},
		{"DELETE", []string{"Origin", "https://evil.example.org"}, refused},
		{"PATCH", []string{"Sec-Fetch-Site", "cross-site"}, refused},
		{"GET", []string{"Sec-Fetch-Site", "cross-site", "Origin", "https://evil.example.org"}, "ok"},
	} {
		if got := call(x.method, "/thing", x.headers...); got != x.want {
			t.Errorf("%s %v: %s", x.method, x.headers, got)
		}
	}
	me = &Session{MustChange: true}
	for path, want := range map[string]string{"/access": "ok", "/session": "ok", "/session/password": "ok", "/me": change, "/thing": change, "/thing/1": change, "/thing/1/access": change} {
		if got := call("PUT", path); got != want {
			t.Errorf("%s with a temporary password: %s", path, got)
		}
	}
	if got := call("PUT", "/session/password", "Sec-Fetch-Site", "cross-site"); got != refused {
		t.Errorf("changing it from another site: %s", got)
	}
	me.MustChange = false
	if got := call("PUT", "/thing"); got != "ok" {
		t.Errorf("once it is changed: %s", got)
	}
}

type token struct{ claims map[string]any }

func (v token) Verify(*http.Request) (*auth.Principal, error) {
	if v.claims == nil {
		return nil, auth.ErrUnauthenticated
	}
	return &auth.Principal{Subject: "somebody", Roles: []string{"admin"}, Permissions: []string{"*"}, Claims: v.claims}, nil
}

func TestFromToken(t *testing.T) {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	p, err := service().FromToken(token{map[string]any{"account": "ANA"}}, "account").Verify(r)
	if err != nil || p.Subject != "p1" || len(p.Roles) != 0 || len(p.Permissions) != 1 || p.Permissions[0] != "svc:thing:read" {
		t.Fatalf("what the token says about rights does not count: %+v %v", p, err)
	}
	if SessionOf(auth.NewContext(context.Background(), p)) != nil {
		t.Error("there is no session here")
	}
	for _, claims := range []map[string]any{nil, {}, {"account": ""}, {"account": "nobody"}, {"account": 7}, {"sub": "ana"}} {
		if p, err := service().FromToken(token{claims}, "account").Verify(r); !errors.Is(err, auth.ErrUnauthenticated) {
			t.Errorf("%v: %+v %v", claims, p, err)
		}
	}
	s := service()
	s.dir = fake{active: false}
	if _, err := s.FromToken(token{map[string]any{"account": "ana"}}, "account").Verify(r); !errors.Is(err, auth.ErrUnauthenticated) {
		t.Errorf("somebody who is not active: %v", err)
	}
}

func TestSessionEndsWithWhateverComesFirst(t *testing.T) {
	s, now := service(), time.Now()
	if got := s.until(now, now.Add(90*time.Minute)); !got.Equal(now.Add(time.Hour)) {
		t.Errorf("without a request: %v", got.Sub(now))
	}
	if got := s.until(now, now.Add(10*time.Minute)); !got.Equal(now.Add(10 * time.Minute)) {
		t.Errorf("at the hard end: %v", got.Sub(now))
	}
}
