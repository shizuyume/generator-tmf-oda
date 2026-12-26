// Package files keeps what people send: photos, signatures, pictures of themselves.
// The content is in a folder, everything about it in the table stored_file, and each
// file belongs to one record. Who may open it is asked of the API that has the record.
// The contract with the frontend is docs/app-contract.md, 6, of the generator.
package files

import (
	"context"
	"errors"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	"golang.org/x/sync/semaphore"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
)

// Owner is the record a file belongs to.
type Owner struct {
	Collection string // path segment
	Record     string // id
	Field      string // attribute, or the code of a field in a form
}

// Rule is what may be stored.
type Rule struct {
	Accept []string // media types, judged by the content
	MaxKB  int      // 0 = only the limit of the service
}

// File is a stored file.
type File struct {
	ID         string     `gorm:"column:id;primaryKey"`
	Collection string     `gorm:"column:collection"`
	Record     string     `gorm:"column:record_id"`
	Field      string     `gorm:"column:field"`
	Name       string     `gorm:"column:name"`
	Type       string     `gorm:"column:type"`
	Size       int64      `gorm:"column:size"`
	SHA256     string     `gorm:"column:sha256"`
	CreatedBy  string     `gorm:"column:created_by"`
	CreatedAt  time.Time  `gorm:"column:created_at"`
	DeletedAt  *time.Time `gorm:"column:deleted_at"`
}

func (File) TableName() string { return "stored_file" }

// Store is the folder with the files. Each content is there once, however many files
// have it: <first two characters of its SHA-256>/<all of them>.
type Store struct {
	dir     string
	max     int64
	drawing *semaphore.Weighted // pixels
}

// New returns the store; the folder is made when the first file comes.
func New(dir string, maxBytes int64) *Store {
	return &Store{dir: dir, max: maxBytes, drawing: semaphore.NewWeighted(maxPixels)}
}

func (s *Store) path(sha256 string) string { return filepath.Join(s.dir, sha256[:2], sha256) }

// Copy makes the content of a file belong to another record as well.
func (s *Store) Copy(ctx context.Context, tx *gorm.DB, id string, owner Owner, by string) (*File, error) {
	var f File
	err := tx.WithContext(ctx).Clauses(clause.Locking{Strength: "SHARE"}).Where("id = ? AND deleted_at IS NULL", id).Take(&f).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, apperr.NotFound("File", id)
	}
	if err != nil {
		return nil, err
	}
	return create(tx.WithContext(ctx), f, owner, by)
}

// create adds a file with the content of f.
func create(tx *gorm.DB, f File, owner Owner, by string) (*File, error) {
	f.ID, f.CreatedBy, f.CreatedAt = uuid.NewString(), by, time.Now().UTC()
	f.Collection, f.Record, f.Field = owner.Collection, owner.Record, owner.Field
	return &f, tx.Create(&f).Error
}

// Find is what is known about a file that has not been removed; nil when there is none.
func (s *Store) Find(ctx context.Context, db *gorm.DB, id string) (*File, error) {
	var found []File
	err := db.WithContext(ctx).Where("id = ? AND deleted_at IS NULL", id).Limit(1).Find(&found).Error
	if err != nil || len(found) == 0 {
		return nil, err
	}
	return &found[0], nil
}

// Open reads the content.
func (s *Store) Open(f *File) (io.ReadSeekCloser, error) { return os.Open(s.path(f.SHA256)) }

// Serve answers a request with a file. The browser shows pictures and only saves
// anything else, runs nothing of it, and asks again each time whether it may have it.
func (s *Store) Serve(w http.ResponseWriter, r *http.Request, f *File) error {
	content, err := s.Open(f)
	if err != nil {
		return err
	}
	defer func() { _ = content.Close() }()
	shown := "attachment"
	if _, drawn := pictures[f.Type]; drawn {
		shown = "inline"
	}
	h := w.Header()
	h.Set("Content-Type", f.Type)
	h.Set("Content-Disposition", mime.FormatMediaType(shown, map[string]string{"filename": f.Name}))
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; sandbox")
	h.Set("Cache-Control", "private, no-cache")
	h.Set("ETag", `"`+f.SHA256+`"`)
	http.ServeContent(w, r, "", time.Time{}, content)
	return nil
}

// Remove takes a file from its record. The content stays until nobody needs it.
func (s *Store) Remove(ctx context.Context, tx *gorm.DB, id string) error {
	return tx.WithContext(ctx).Model(&File{}).Where("id = ? AND deleted_at IS NULL", id).Update("deleted_at", time.Now().UTC()).Error
}

// Address is where a file can be opened: what the API gives for an attribute of
// type file.
func Address(basePath, id string) string { return "/" + basePath + "/file/" + id }
