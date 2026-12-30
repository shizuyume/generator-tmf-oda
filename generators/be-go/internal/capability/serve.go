package capability

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
)

// Serve answers GET /<basePath>/capabilities: the list with only what may agrees to (For), and the
// ETag of what is left. Whoever sends that tag back in If-None-Match has the list already, and gets
// 304 without it. What one caller is told is not for others: a cache keeps it for that caller, and
// asks each time whether it is still so. An error is returned before anything is written.
func (l *List) Serve(w http.ResponseWriter, r *http.Request, may func(permission string) bool) error {
	kept, err := l.For(may)
	if err != nil {
		return err
	}
	var body bytes.Buffer
	if err := json.Compact(&body, kept); err != nil {
		return err
	}
	tag := Tag(body.Bytes())
	h := w.Header()
	h.Set("ETag", tag)
	h.Set("Cache-Control", "private, no-cache")
	if unchanged(r.Header.Values("If-None-Match"), tag) {
		w.WriteHeader(http.StatusNotModified)
		return nil
	}
	h.Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body.Bytes()) // whoever asked is gone; there is nobody to tell
	return nil
}

// Tag is the ETag of a list as one caller is told it: another one whenever anything in it is.
func Tag(list []byte) string {
	sum := sha256.Sum256(list)
	return `"` + hex.EncodeToString(sum[:8]) + `"`
}

// unchanged reports whether the values of If-None-Match name tag, or any tag at all ("*"): the caller
// has what it says already. A weak tag (W/"…") names the same as a strong one: RFC 9110, 13.1.2.
func unchanged(ifNoneMatch []string, tag string) bool {
	for _, line := range ifNoneMatch {
		for _, t := range strings.Split(line, ",") {
			t = strings.TrimSpace(t)
			if t == "*" || strings.TrimPrefix(t, "W/") == tag {
				return true
			}
		}
	}
	return false
}
