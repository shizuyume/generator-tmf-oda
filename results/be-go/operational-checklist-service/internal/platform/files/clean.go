package files

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
)

// What nobody needs any more stays for a day: what was just sent has no row yet, and a
// backup of the database from last night still finds what was removed since.
const (
	keep  = 24 * time.Hour
	every = 6 * time.Hour
)

// Run takes away contents no record needs any more, now and then, until ctx ends.
// Several instances may do so at the same time.
func (s *Store) Run(ctx context.Context, db *gorm.DB) error {
	for {
		if err := s.clean(ctx, db.WithContext(ctx), time.Now().Add(-keep)); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "cleaning up files failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(every):
		}
	}
}

// clean removes what is older than old: the rows of removed files, contents without a
// row, and what was sent but never stored.
func (s *Store) clean(ctx context.Context, db *gorm.DB, old time.Time) error {
	folders, err := os.ReadDir(s.dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil // nobody has sent anything yet
	}
	if err != nil {
		return err
	}
	var used bool
	if err := db.Raw(`SELECT EXISTS (SELECT 1 FROM "stored_file")`).Scan(&used).Error; err != nil {
		return err
	}
	if err := db.Where("deleted_at < ?", old).Delete(&File{}).Error; err != nil {
		return err
	}
	for _, folder := range folders {
		if name := folder.Name(); name == incoming || used && len(name) == 2 {
			if err := s.cleanFolder(ctx, db, name, old); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Store) cleanFolder(ctx context.Context, db *gorm.DB, folder string, old time.Time) error {
	entries, err := os.ReadDir(filepath.Join(s.dir, folder))
	if err != nil {
		return err
	}
	var names []string
	for _, e := range entries {
		info, err := e.Info()
		if err != nil || !info.ModTime().Before(old) {
			continue
		}
		if folder == incoming {
			_ = os.Remove(filepath.Join(s.dir, folder, e.Name()))
		} else if len(e.Name()) == 64 && strings.HasPrefix(e.Name(), folder) {
			names = append(names, e.Name())
		}
	}
	for some := range slices.Chunk(names, 1000) {
		var needed []string
		if err := db.Model(&File{}).Where("sha256 IN ?", some).Distinct().Pluck("sha256", &needed).Error; err != nil {
			return err
		}
		for _, sum := range some {
			if slices.Contains(needed, sum) {
				continue
			}
			if err := s.drop(db, sum, old); err != nil {
				return err
			}
		}
	}
	return ctx.Err()
}

// drop removes a content, unless somebody has stored the same in the meantime.
func (s *Store) drop(db *gorm.DB, sum string, old time.Time) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var ok bool
		if err := tx.Raw("SELECT pg_try_advisory_xact_lock(?)", lockOf(sum)).Scan(&ok).Error; err != nil || !ok {
			return err
		}
		// a second statement: only that sees what was committed before the lock was free
		if err := tx.Raw(`SELECT NOT EXISTS (SELECT 1 FROM "stored_file" WHERE "sha256" = ?)`, sum).Scan(&ok).Error; err != nil || !ok {
			return err
		}
		if info, err := os.Stat(s.path(sum)); err != nil || !info.ModTime().Before(old) {
			return nil // another instance was here first
		}
		return os.Remove(s.path(sum))
	})
}
