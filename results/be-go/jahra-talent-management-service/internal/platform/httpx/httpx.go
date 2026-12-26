// Package httpx holds the HTTP conventions every resource shares: paging,
// attribute selection, list headers and body reading.
package httpx

import (
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
	"example.com/tmf/jahra-talent-management-service/internal/platform/jsonx"
)

// ListConfig controls list responses.
type ListConfig struct {
	DefaultLimit int
	MaxLimit     int
	Partial206   bool // answer 206 when the page is a proper subset (TMF630 4.x style)
}

// Paging reads offset and limit. Both must be integers; offset >= 0 and
// 1 <= limit <= MaxLimit.
func Paging(c *gin.Context, cfg ListConfig) (offset, limit int, err error) {
	offset, limit = 0, cfg.DefaultLimit
	if v := c.Query("offset"); v != "" {
		n, e := strconv.Atoi(v)
		if e != nil || n < 0 {
			return 0, 0, apperr.BadRequest("offset must be an integer >= 0")
		}
		offset = n
	}
	if v := c.Query("limit"); v != "" {
		n, e := strconv.Atoi(v)
		if e != nil || n < 1 || n > cfg.MaxLimit {
			return 0, 0, apperr.BadRequest("limit must be an integer between 1 and " + strconv.Itoa(cfg.MaxLimit))
		}
		limit = n
	}
	return offset, limit, nil
}

// Fields returns the requested attribute names (?fields=a,b, repeatable). Nil
// means the full resource; "fields=" (empty) also means the full resource.
func Fields(c *gin.Context) []string {
	var out []string
	for _, v := range c.QueryArray("fields") {
		for _, f := range strings.Split(v, ",") {
			if f = strings.TrimSpace(f); f != "" {
				out = append(out, f)
			}
		}
	}
	return out
}

// Project keeps the requested top-level properties of v plus the always-present
// ones (id, href, and @type for TMF v5). Unknown names are ignored.
func Project(v any, fields []string, always ...string) (any, error) {
	if len(fields) == 0 {
		return v, nil
	}
	data, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	var all map[string]json.RawMessage
	if err := json.Unmarshal(data, &all); err != nil {
		return nil, err
	}
	out := make(map[string]json.RawMessage, len(fields)+len(always))
	for _, k := range append(append([]string{}, always...), fields...) {
		if raw, ok := all[k]; ok {
			out[k] = raw
		}
	}
	return out, nil
}

// WriteList writes a collection: a bare JSON array with X-Total-Count (all
// matches) and X-Result-Count (this page).
func WriteList(c *gin.Context, cfg ListConfig, items any, total int64, count, offset int) {
	c.Header("X-Total-Count", strconv.FormatInt(total, 10))
	c.Header("X-Result-Count", strconv.Itoa(count))
	status := http.StatusOK
	if cfg.Partial206 && int64(offset+count) < total {
		status = http.StatusPartialContent
	}
	c.JSON(status, items)
}

// CleanInput refuses ids and query values no database text can hold (NUL,
// broken UTF-8) with a 400, on every route.
func CleanInput() gin.HandlerFunc {
	return func(c *gin.Context) {
		bad := !cleanText(c.Request.URL.Path)
		for k, vs := range c.Request.URL.Query() {
			bad = bad || !cleanText(k)
			for _, v := range vs {
				bad = bad || !cleanText(v)
			}
		}
		if bad {
			apperr.Write(c, apperr.BadRequest("the address contains characters that are not text"))
			return
		}
		c.Next()
	}
}

func cleanText(s string) bool { return utf8.ValidString(s) && !strings.Contains(s, "\x00") }

// ETag writes the version of a record, which a client sends back in If-Match.
func ETag(c *gin.Context, revision int64) { c.Header("ETag", `"`+strconv.FormatInt(revision, 10)+`"`) }

// IfMatch returns the versions the client is willing to change; nil means any.
// What is not a version of ours matches none.
func IfMatch(c *gin.Context) []int64 {
	h := strings.TrimSpace(c.GetHeader("If-Match"))
	if h == "" || h == "*" {
		return nil
	}
	out := []int64{}
	for _, tag := range strings.Split(h, ",") {
		tag = strings.TrimSpace(tag)
		if n, err := strconv.ParseInt(strings.Trim(tag, `"`), 10, 64); err == nil && strings.HasPrefix(tag, `"`) {
			out = append(out, n)
		}
	}
	return out
}

// IdempotencyKey returns the key that makes a repeated POST safe; "" without one.
func IdempotencyKey(c *gin.Context) (string, error) {
	k := c.GetHeader("Idempotency-Key")
	for _, r := range k {
		if r <= ' ' || r > '~' {
			return "", apperr.BadRequest("Idempotency-Key must be plain text without spaces")
		}
	}
	if len(k) > 200 {
		return "", apperr.BadRequest("Idempotency-Key must be at most 200 characters long")
	}
	return k, nil
}

// ReadObject reads a JSON object body. application/json and
// application/merge-patch+json are accepted (same merge semantics);
// json-patch media types are 415 unless the route supports them. A body without
// a Content-Type is refused too: a browser would send one from any other site
// with the user's session, without asking this service first.
func ReadObject(c *gin.Context) (jsonx.Obj, error) {
	mt, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if err != nil {
		return nil, apperr.New(http.StatusUnsupportedMediaType, "Missing or invalid Content-Type; use application/json")
	}
	switch mt {
	case "application/json", "application/merge-patch+json":
	default:
		return nil, apperr.New(http.StatusUnsupportedMediaType, "Unsupported Content-Type "+mt+"; use application/json or application/merge-patch+json")
	}
	data, err := io.ReadAll(c.Request.Body)
	if err != nil {
		return nil, apperr.From(err)
	}
	o, err := jsonx.ParseObject(data)
	if err != nil {
		return nil, apperr.BadRequest(err.Error())
	}
	return o, nil
}

// ReadGiven is ReadObject for a request that may have nothing to say.
func ReadGiven(c *gin.Context) (jsonx.Obj, error) {
	if c.Request.ContentLength == 0 {
		return jsonx.Obj{}, nil
	}
	return ReadObject(c)
}

// IsJSONPatch reports whether the request uses a JSON Patch media type.
func IsJSONPatch(c *gin.Context) bool {
	mt, _, _ := mime.ParseMediaType(c.GetHeader("Content-Type"))
	return mt == "application/json-patch+json" || mt == "application/json-patch-query+json"
}
