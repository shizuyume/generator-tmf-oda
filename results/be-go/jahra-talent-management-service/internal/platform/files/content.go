package files

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"unicode"

	"gorm.io/gorm"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
)

// incoming is the folder for what does not belong to anybody yet.
const incoming = "incoming"

// Content is what somebody has sent, checked and ready for Put. Close it in any case.
type Content struct {
	Type   string
	Size   int64
	SHA256 string
	temp   string
}

// Close throws away what was not stored.
func (c *Content) Close() { _ = os.Remove(c.temp) }

// Receive reads what somebody sends, and refuses (file-type, file-size) what rule does
// not allow. It is for before the transaction: senders can be slow.
func (s *Store) Receive(ctx context.Context, rule Rule, content io.Reader) (*Content, error) {
	c, err := s.receive(ctx, rule, content)
	if err != nil {
		// A browser that cannot finish sending reports a broken connection, not the reason.
		_, _ = io.Copy(io.Discard, &source{ctx: ctx, r: content, limit: s.max})
	}
	return c, err
}

func (s *Store) receive(ctx context.Context, rule Rule, content io.Reader) (*Content, error) {
	limit := s.max
	if rule.MaxKB > 0 {
		limit = min(limit, int64(rule.MaxKB)<<10)
	}
	in := bufio.NewReader(&source{ctx: ctx, r: content, limit: limit})
	head, err := in.Peek(512)
	if err != nil && err != io.EOF {
		return nil, err
	}
	kind, _, _ := strings.Cut(http.DetectContentType(head), ";")
	if !slices.Contains(rule.Accept, kind) {
		return nil, apperr.Refuse(http.StatusBadRequest, "file-type", "The file has to be one of: "+strings.Join(rule.Accept, ", "))
	}
	c, err := s.write(kind, func(w io.Writer) error { _, err := io.Copy(w, in); return err })
	if _, drawn := pictures[kind]; err != nil || !drawn {
		return c, err
	}
	defer c.Close()
	return s.redraw(ctx, c)
}

// source is a sender: it ends with the request, and refuses what is too much.
type source struct {
	ctx         context.Context
	r           io.Reader
	limit, read int64
}

func (s *source) Read(p []byte) (int, error) {
	if err := s.ctx.Err(); err != nil {
		return 0, err
	}
	n, err := s.r.Read(p)
	s.read += int64(n)
	var tooLarge *http.MaxBytesError
	if s.read > s.limit || errors.As(err, &tooLarge) {
		return 0, apperr.Refuse(http.StatusRequestEntityTooLarge, "file-size", fmt.Sprintf("The file is larger than %d KB", s.limit>>10))
	}
	if err != nil && err != io.EOF {
		return n, &apperr.Error{Status: http.StatusBadRequest, Message: "The file did not arrive completely", Err: err}
	}
	return n, err
}

// write puts what fill gives it into a new file in incoming.
func (s *Store) write(kind string, fill func(io.Writer) error) (*Content, error) {
	dir := filepath.Join(s.dir, incoming)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}
	f, err := os.CreateTemp(dir, "*")
	if err != nil {
		return nil, err
	}
	c, sum := &Content{Type: kind, temp: f.Name()}, sha256.New()
	err = fill(io.MultiWriter(f, sum))
	if err == nil {
		c.Size, err = f.Seek(0, io.SeekCurrent)
	}
	if err == nil {
		err = f.Sync() // it has to be there when the database says so
	}
	err = errors.Join(err, f.Close())
	if err != nil {
		c.Close()
		return nil, err
	}
	c.SHA256 = hex.EncodeToString(sum.Sum(nil))
	return c, nil
}

// Put stores c for owner in tx. name is what the sender calls it.
func (s *Store) Put(ctx context.Context, tx *gorm.DB, owner Owner, name, by string, c *Content) (*File, error) {
	tx = tx.WithContext(ctx)
	// Run lets a content be while somebody is storing the same.
	if err := tx.Exec("SELECT pg_advisory_xact_lock_shared(?)", lockOf(c.SHA256)).Error; err != nil {
		return nil, err
	}
	if err := s.place(c); err != nil {
		return nil, err
	}
	return create(tx, File{Name: called(name, c.Type), Type: c.Type, Size: c.Size, SHA256: c.SHA256}, owner, by)
}

// place moves a content to its folder, unless it is there already.
func (s *Store) place(c *Content) error {
	to := s.path(c.SHA256)
	there := func() bool {
		info, err := os.Stat(to)
		return err == nil && info.Size() == c.Size
	}
	if there() {
		return nil
	}
	err := os.MkdirAll(filepath.Dir(to), 0o750)
	if err == nil {
		err = os.Rename(c.temp, to)
	}
	if err != nil && there() { // somebody else was quicker
		return nil
	}
	return err
}

// lockOf is the number of the advisory lock for a content.
func lockOf(sum string) int64 {
	b, _ := hex.DecodeString(sum[:16])
	return int64(binary.BigEndian.Uint64(b))
}

// endings of the names of files whose type is known: a name must not promise something
// else, such as a program.
var endings = map[string][]string{"image/jpeg": {".jpg", ".jpeg"}, "image/png": {".png"}, "application/pdf": {".pdf"}}

// called is the name under which a file is saved by whoever opens it.
func called(name, kind string) string {
	name = strings.Map(func(r rune) rune {
		if !unicode.IsPrint(r) || strings.ContainsRune(`<>:"|?*`, r) {
			return -1
		}
		return r
	}, path.Base(strings.ReplaceAll(name, `\`, "/")))
	name = strings.Trim(name, ". /")
	ending := path.Ext(name)
	if known := endings[kind]; known != nil && !slices.Contains(known, strings.ToLower(ending)) {
		ending = known[0]
	} else {
		name = strings.TrimSuffix(name, ending)
	}
	if name == "" {
		name = "file"
	}
	cut := func(s string, n int) string { r := []rune(s); return string(r[:min(n, len(r))]) }
	return cut(name, 200) + cut(ending, 20)
}
