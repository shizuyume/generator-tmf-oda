package account

import (
	"context"
	"strings"
	"time"

	"gorm.io/gorm"
)

// normal is what two ways to write a login have in common.
func normal(login string) string { return strings.ToLower(strings.Join(strings.Fields(login), " ")) }

// count writes an attempt down before the password is looked at, so that many at the
// same moment get no more tries than one after the other. It returns how long the login
// has to wait; 0 = this one may go on.
func (s *Service) count(ctx context.Context, login string) (time.Duration, error) {
	now, key := time.Now().UTC(), digest(normal(login))
	past := now.Add(-s.cfg.Lock) // attempts before this are forgotten
	res := s.sql(ctx).Exec(`INSERT INTO "account_attempt" AS a ("login", "failures", "last_at") VALUES (?, 1, ?)
		ON CONFLICT ("login") DO UPDATE SET "failures" = CASE WHEN a."last_at" <= ? THEN 1 ELSE a."failures" + 1 END, "last_at" = excluded."last_at"
		WHERE a."last_at" <= ? OR a."failures" < ?`, key, now, past, past, s.cfg.MaxFailures)
	if res.Error != nil || res.RowsAffected == 1 {
		return 0, res.Error
	}
	var last time.Time
	err := s.sql(ctx).Raw(`SELECT "last_at" FROM "account_attempt" WHERE "login" = ?`, key).Scan(&last).Error
	return max(last.Add(s.cfg.Lock).Sub(now), time.Second), err
}

// forget lets a login start anew.
func forget(tx *gorm.DB, login string) error {
	return tx.Exec(`DELETE FROM "account_attempt" WHERE "login" = ?`, digest(normal(login))).Error
}

// tidy takes away what no longer counts: a few rows whenever one is added, so there is
// no need for a job and nobody has to wait for it.
func (s *Service) tidy(ctx context.Context) {
	now := time.Now().UTC()
	for _, x := range []struct {
		sql  string
		past time.Time
	}{
		{`DELETE FROM "account_attempt" WHERE "login" IN (SELECT "login" FROM "account_attempt" WHERE "last_at" <= ? LIMIT 100 FOR UPDATE SKIP LOCKED)`, now.Add(-s.cfg.Lock)},
		{`DELETE FROM "account_session" WHERE "token" IN (SELECT "token" FROM "account_session" WHERE "seen_at" <= ? LIMIT 100 FOR UPDATE SKIP LOCKED)`, now.Add(-s.cfg.Idle)},
	} {
		if err := s.sql(ctx).Exec(x.sql, x.past).Error; err != nil {
			s.log.WarnContext(ctx, "old sign-ins stay for now", "error", err)
		}
	}
}
