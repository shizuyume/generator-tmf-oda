// Package account signs people in: their passwords, their sessions, and who they
// are. Who they are and what they may do is known by the API that keeps them
// (Directory); this package only knows ids and logins. The contract with the
// frontend is docs/app-contract.md, 3, of the generator.
package account

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"golang.org/x/sync/semaphore"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
	"example.com/tmf/jahra-talent-management-service/internal/platform/auth"
	"example.com/tmf/jahra-talent-management-service/internal/platform/database"
)

// Person is somebody who can sign in.
type Person struct {
	ID, Login, Name string
	Photo           string // address of the picture; empty = none
	Active          bool
}

// Directory is the API that keeps the people (internal/<api>/access).
type Directory interface {
	// ByLogin and ByID find a person who has not been deleted; nil when there is none.
	ByLogin(ctx context.Context, login string) (*Person, error)
	ByID(ctx context.Context, id string) (*Person, error)
	// Principal is what the person may do at this moment.
	Principal(ctx context.Context, p *Person) (*auth.Principal, error)
	// People are the ids of everybody who is active.
	People(ctx context.Context) ([]string, error)
}

// Config is how long things last and how careful to be.
type Config struct {
	Idle, Max    time.Duration // a session ends after Idle without a request, and after Max in any case
	Secure       bool          // the cookie only travels over https
	MaxFailures  int           // wrong passwords before a login has to wait
	Lock         time.Duration // for this long
	MinLength    int           // of a password
	TemporaryFor time.Duration // a password somebody else has set works for this long
}

// Service signs people in. It is the auth.Verifier of AUTH_MODE=password.
type Service struct {
	db    *gorm.DB
	dir   Directory
	cfg   Config
	log   *slog.Logger
	turns *semaphore.Weighted // to make a hash
	sites *http.CrossOriginProtection
}

// New returns the service; the tables are those of migrations/account.
func New(db *gorm.DB, dir Directory, cfg Config, log *slog.Logger) *Service {
	return &Service{db: db, dir: dir, cfg: cfg, log: log, turns: semaphore.NewWeighted(hashesAtOnce), sites: http.NewCrossOriginProtection()}
}

func (s *Service) sql(ctx context.Context) *gorm.DB { return discreet(s.db.WithContext(ctx)) }

// discreet keeps statements out of the log, because the values in them are hashes.
func discreet(db *gorm.DB) *gorm.DB {
	return db.Session(&gorm.Session{Logger: silent{db.Logger}})
}

type silent struct{ logger.Interface }

func (l silent) Trace(ctx context.Context, begin time.Time, fc func() (string, int64), err error) {
	l.Interface.Trace(ctx, begin, func() (string, int64) {
		_, rows := fc()
		return "(about signing in)", rows
	}, err)
}

// credential is how the password of a person is kept (table account_password).
type credential struct {
	Hash      string
	Temporary bool
	ExpiresAt *time.Time // of a temporary one
}

// SignIn starts a session for whoever knows the password of a login. token is for their
// cookie (SetCookie). What is refused is an apperr error, in this order: locked,
// credentials, and only with the right password inactive and temporary-expired.
func (s *Service) SignIn(ctx context.Context, login, password string) (token string, who *auth.Principal, err error) {
	p, err := s.dir.ByLogin(ctx, login)
	if err != nil {
		return "", nil, err
	}
	token, me, err := s.start(ctx, login, p, password)
	if err != nil {
		s.note(ctx, "sign-in refused", login, p, err)
		return "", nil, err
	}
	s.log.InfoContext(ctx, "signed in", "login", p.Login, "person", p.ID)
	who, err = s.principal(ctx, p, me)
	return token, who, err
}

func (s *Service) start(ctx context.Context, login string, p *Person, password string) (string, *Session, error) {
	kept, err := s.check(ctx, login, p, password)
	if err != nil {
		return "", nil, err
	}
	now := time.Now().UTC()
	if !p.Active {
		return "", nil, apperr.Refuse(http.StatusForbidden, "inactive", "This account is not active")
	}
	if kept.ExpiresAt != nil && kept.ExpiresAt.Before(now) {
		return "", nil, apperr.Refuse(http.StatusForbidden, "temporary-expired", "The temporary password is no longer valid; ask for a new one")
	}
	token, digested := newToken()
	ends := now.Add(s.cfg.Max)
	// not if the password was changed after it was looked at
	res := s.sql(ctx).Exec(`INSERT INTO "account_session" ("token", "person", "created_at", "seen_at", "ends_at")
		SELECT ?, "person", ?, ?, ? FROM "account_password" WHERE "person" = ? AND "hash" = ? FOR SHARE`, digested, now, now, ends, p.ID, kept.Hash)
	if res.Error == nil && res.RowsAffected == 0 {
		return "", nil, wrong()
	}
	return token, &Session{MustChange: kept.Temporary, Until: s.until(now, ends), token: digested}, res.Error
}

func wrong() error {
	return apperr.Refuse(http.StatusUnauthorized, "credentials", "The login or the password is wrong")
}

// check looks at the password somebody gives. p is who has the login; nil, for a login
// nobody has, takes as long as a wrong password and gets the same answer.
func (s *Service) check(ctx context.Context, login string, p *Person, password string) (*credential, error) {
	// Whoever is still waiting for a turn has not had an attempt.
	if err := s.turns.Acquire(ctx, 1); err != nil {
		return nil, err
	}
	defer s.turns.Release(1)
	id := ""
	if p != nil {
		id, login = p.ID, p.Login // one count, however it is written
	}
	s.tidy(ctx)
	wait, err := s.count(ctx, login)
	if err != nil {
		return nil, err
	}
	if wait > 0 {
		return nil, &apperr.Error{Status: http.StatusTooManyRequests, Problem: "locked", Message: "Too many attempts; try again later", After: wait}
	}
	var kept credential
	if err := s.sql(ctx).Raw(`SELECT "hash", "temporary", "expires_at" FROM "account_password" WHERE "person" = ?`, id).Scan(&kept).Error; err != nil {
		return nil, err
	}
	if !matches(kept.Hash, password) {
		return nil, wrong()
	}
	return &kept, forget(s.sql(ctx), login)
}

// note writes down that somebody was refused. A fault is in the log already. A login nobody
// has is left out: it may be a password that was typed into the wrong field.
func (s *Service) note(ctx context.Context, what, login string, p *Person, err error) {
	if why := apperr.From(err).Problem; why != "" {
		who := ""
		if p == nil {
			login = ""
		} else {
			who = p.ID
		}
		s.log.WarnContext(ctx, what, "login", login, "person", who, "reason", why)
	}
}

// ChangePassword gives the caller the password they have chosen. Their other sessions
// end; this one goes on with a new token, which is for the cookie.
func (s *Service) ChangePassword(ctx context.Context, current, next string) (token string, err error) {
	me := SessionOf(ctx)
	if me == nil {
		return "", apperr.Forbidden("You did not sign in here with a password")
	}
	who, _ := auth.FromContext(ctx)
	p, err := s.dir.ByID(ctx, who.Subject)
	if err != nil {
		return "", err
	}
	if p == nil {
		return "", wrong()
	}
	kept, err := s.check(ctx, p.Login, p, current)
	if err != nil {
		s.note(ctx, "password not changed", p.Login, p, err)
		return "", err
	}
	if err := s.weak(next, current, p.Login); err != nil {
		return "", err
	}
	hashed, err := s.hash(ctx, next)
	if err != nil {
		return "", err
	}
	token, digested := newToken()
	err = database.WithTx(ctx, s.db, func(tx *gorm.DB) error {
		tx = discreet(tx)
		res := tx.Exec(`UPDATE "account_password" SET "hash" = ?, "temporary" = false, "expires_at" = NULL, "changed_at" = ?, "changed_by" = ? WHERE "person" = ? AND "hash" = ?`,
			hashed, time.Now().UTC(), p.ID, p.ID, kept.Hash)
		if res.Error == nil && res.RowsAffected == 0 {
			return wrong() // it has just been changed
		}
		if res.Error != nil {
			return res.Error
		}
		if err := tx.Exec(`DELETE FROM "account_session" WHERE "person" = ? AND "token" <> ?`, p.ID, me.token).Error; err != nil {
			return err
		}
		return tx.Exec(`UPDATE "account_session" SET "token" = ? WHERE "token" = ?`, digested, me.token).Error
	})
	if err != nil {
		return "", err
	}
	s.log.InfoContext(ctx, "password changed", "person", p.ID)
	return token, nil
}

// Temporary is a password somebody else hands over. It works until then, and has to be
// changed first.
type Temporary struct {
	Password string
	Until    time.Time
	hash     string
}

// HasPassword reports whether somebody has a password that works: their own, or a temporary
// one that is still valid.
func (s *Service) HasPassword(ctx context.Context, person string) (bool, error) {
	var n int64
	err := s.sql(ctx).Raw(`SELECT count(*) FROM "account_password" WHERE "person" = ? AND ("expires_at" IS NULL OR "expires_at" > ?)`, person, time.Now().UTC()).Scan(&n).Error
	return n > 0, err
}

// NewTemporary makes one for Reset. It takes a moment, so do it before the transaction.
func (s *Service) NewTemporary(ctx context.Context) (*Temporary, error) {
	t := &Temporary{Password: readable(), Until: time.Now().UTC().Add(s.cfg.TemporaryFor).Truncate(time.Second)}
	var err error
	t.hash, err = s.hash(ctx, t.Password)
	return t, err
}

// Reset makes t the password of p: their sessions end, and their login has to wait no
// longer. by is who does it.
func (s *Service) Reset(ctx context.Context, tx *gorm.DB, p *Person, t *Temporary, by string) error {
	if !p.Active {
		return apperr.Refuse(http.StatusConflict, "status", "This account is not active")
	}
	tx = discreet(tx.WithContext(ctx))
	// the password first: whoever is signing in with the old one at this moment waits for it
	if err := tx.Exec(`INSERT INTO "account_password" ("person", "hash", "temporary", "expires_at", "changed_at", "changed_by") VALUES (?, ?, true, ?, ?, ?)
		ON CONFLICT ("person") DO UPDATE SET "hash" = excluded."hash", "temporary" = true, "expires_at" = excluded."expires_at", "changed_at" = excluded."changed_at", "changed_by" = excluded."changed_by"`,
		p.ID, t.hash, t.Until, time.Now().UTC(), by).Error; err != nil {
		return err
	}
	if err := tx.Exec(`DELETE FROM "account_session" WHERE "person" = ?`, p.ID).Error; err != nil {
		return err
	}
	return forget(tx, p.Login)
}

// ResetLogin gives the person with this login a temporary password.
func (s *Service) ResetLogin(ctx context.Context, login string) (password string, until time.Time, err error) {
	p, err := s.dir.ByLogin(ctx, login)
	if err != nil {
		return "", time.Time{}, err
	}
	if p == nil {
		return "", time.Time{}, fmt.Errorf("nobody has the login %q", login)
	}
	t, err := s.NewTemporary(ctx)
	if err != nil {
		return "", time.Time{}, err
	}
	err = database.WithTx(ctx, s.db, func(tx *gorm.DB) error { return s.Reset(ctx, tx, p, t, "") })
	if err != nil {
		return "", time.Time{}, err
	}
	s.log.InfoContext(ctx, "temporary password given", "person", p.ID)
	return t.Password, t.Until, nil
}

// SetInitial gives everybody who has none this password (development only).
func (s *Service) SetInitial(ctx context.Context, password string) (int, error) {
	people, err := s.dir.People(ctx)
	if err != nil {
		return 0, err
	}
	hashed, err := s.hash(ctx, password) // one for all: it is no secret
	if err != nil {
		return 0, err
	}
	n := 0
	for _, id := range people {
		res := s.sql(ctx).Exec(`INSERT INTO "account_password" ("person", "hash", "temporary", "changed_at", "changed_by") VALUES (?, ?, false, ?, '')
			ON CONFLICT ("person") DO NOTHING`, id, hashed, time.Now().UTC())
		if res.Error != nil {
			return n, res.Error
		}
		n += int(res.RowsAffected)
	}
	return n, nil
}

// EndSessions signs somebody out in every browser. They stay out when they become active again.
func EndSessions(ctx context.Context, tx *gorm.DB, person string) error {
	return discreet(tx.WithContext(ctx)).Exec(`DELETE FROM "account_session" WHERE "person" = ?`, person).Error
}

// Forget takes away the password and the sessions of somebody who has been deleted: whoever
// gets their id one day must not get in with them.
func Forget(ctx context.Context, tx *gorm.DB, person string) error {
	tx = discreet(tx.WithContext(ctx))
	if err := tx.Exec(`DELETE FROM "account_password" WHERE "person" = ?`, person).Error; err != nil {
		return err
	}
	return EndSessions(ctx, tx, person)
}

// hash is how a new password will be kept.
func (s *Service) hash(ctx context.Context, password string) (string, error) {
	if err := s.turns.Acquire(ctx, 1); err != nil {
		return "", err
	}
	defer s.turns.Release(1)
	return hash(password), nil
}
