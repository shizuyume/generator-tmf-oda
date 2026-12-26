package account

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"time"

	"example.com/tmf/jahra-talent-management-service/internal/platform/auth"
)

const cookieName = "session"

// Session is that of a caller who has signed in here, with a password.
type Session struct {
	MustChange bool      // it was a temporary password: nothing is possible but changing it (Gate)
	Until      time.Time // the session ends then if nothing else is asked
	token      string    // as the table has it
}

const claim = "account.session"

// SessionOf returns the session of the caller; nil for a system, and for somebody a
// gateway has signed in.
func SessionOf(ctx context.Context) *Session {
	p, ok := auth.FromContext(ctx)
	if !ok {
		return nil
	}
	s, _ := p.Claims[claim].(*Session)
	return s
}

// newToken makes the token of a session, and what the table keeps of it: nobody who
// reads the table can sign in with that.
func newToken() (token, kept string) {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // it never fails
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, digest(token)
}

func digest(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// SetCookie gives the browser the token of its session; an empty one takes it away.
func (s *Service) SetCookie(w http.ResponseWriter, token string) {
	c := &http.Cookie{Name: cookieName, Value: token, Path: "/", HttpOnly: true, Secure: s.cfg.Secure, SameSite: http.SameSiteStrictMode}
	if token == "" {
		c.MaxAge = -1
	}
	http.SetCookie(w, c)
}

// Verify finds the person behind the session cookie of a request.
func (s *Service) Verify(r *http.Request) (*auth.Principal, error) {
	p, err := s.bySession(r)
	return p, s.faults(r, err)
}

// faults writes down why it cannot be told who is asking; the caller only hears that
// they are not signed in.
func (s *Service) faults(r *http.Request, err error) error {
	if err != nil && !errors.Is(err, auth.ErrUnauthenticated) && r.Context().Err() == nil {
		s.log.ErrorContext(r.Context(), "cannot tell who is asking", "error", err)
	}
	return err
}

func (s *Service) bySession(r *http.Request) (*auth.Principal, error) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return nil, auth.ErrUnauthenticated
	}
	ctx, now, kept := r.Context(), time.Now().UTC(), digest(cookie.Value)
	var found struct {
		Person         string
		SeenAt, EndsAt time.Time
		Temporary      bool
	}
	res := s.sql(ctx).Raw(`SELECT s."person", s."seen_at", s."ends_at", p."temporary"
		FROM "account_session" s JOIN "account_password" p ON p."person" = s."person"
		WHERE s."token" = ? AND s."ends_at" > ? AND s."seen_at" > ?`, kept, now, now.Add(-s.cfg.Idle)).Scan(&found)
	if res.Error != nil {
		return nil, res.Error
	}
	if res.RowsAffected == 0 {
		return nil, auth.ErrUnauthenticated
	}
	p, err := s.dir.ByID(ctx, found.Person)
	if err != nil {
		return nil, err
	}
	if p == nil || !p.Active {
		_ = s.SignOut(r) // who becomes active again has to sign in again
		return nil, auth.ErrUnauthenticated
	}
	// Not every request is written down: a session may end a little early, but never late.
	if step := min(time.Minute, s.cfg.Idle/10); now.Sub(found.SeenAt) >= step {
		if err := s.sql(ctx).Exec(`UPDATE "account_session" SET "seen_at" = ? WHERE "token" = ? AND "seen_at" <= ?`, now, kept, now.Add(-step)).Error; err != nil {
			return nil, err
		}
		found.SeenAt = now
	}
	return s.principal(ctx, p, &Session{MustChange: found.Temporary, Until: s.until(found.SeenAt, found.EndsAt), token: kept})
}

func (s *Service) until(seen, ends time.Time) time.Time {
	if idle := seen.Add(s.cfg.Idle); idle.Before(ends) {
		return idle
	}
	return ends
}

// principal is what p may do, with the session they came by.
func (s *Service) principal(ctx context.Context, p *Person, by *Session) (*auth.Principal, error) {
	out, err := s.dir.Principal(ctx, p)
	if err != nil {
		return nil, err
	}
	if out.Claims == nil {
		out.Claims = map[string]any{}
	}
	out.Claims[claim] = by
	return out, nil
}

// SignOut ends the session a request comes with, if there is one.
func (s *Service) SignOut(r *http.Request) error {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return nil
	}
	return s.sql(r.Context()).Exec(`DELETE FROM "account_session" WHERE "token" = ?`, digest(cookie.Value)).Error
}

// FromToken lets a gateway sign people in: the token says who it is (claim), and
// the directory what they may do.
func (s *Service) FromToken(token auth.Verifier, claim string) auth.Verifier {
	return byToken{s: s, token: token, claim: claim}
}

type byToken struct {
	s     *Service
	token auth.Verifier
	claim string
}

func (v byToken) Verify(r *http.Request) (*auth.Principal, error) {
	t, err := v.token.Verify(r)
	if err != nil {
		return nil, err
	}
	login, _ := t.Claims[v.claim].(string)
	if normal(login) == "" {
		return nil, auth.ErrUnauthenticated
	}
	p, err := v.s.dir.ByLogin(r.Context(), login)
	if err != nil {
		return nil, v.s.faults(r, err)
	}
	if p == nil || !p.Active {
		return nil, auth.ErrUnauthenticated
	}
	who, err := v.s.dir.Principal(r.Context(), p)
	return who, v.s.faults(r, err)
}
