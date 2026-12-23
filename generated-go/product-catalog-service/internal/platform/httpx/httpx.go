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

	"github.com/gin-gonic/gin"

	"example.com/tmf/product-catalog-service/internal/platform/apperr"
	"example.com/tmf/product-catalog-service/internal/platform/jsonx"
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

// ReadObject reads a JSON object body. application/json and
// application/merge-patch+json are accepted (same merge semantics);
// json-patch media types are 415 unless the route supports them.
func ReadObject(c *gin.Context) (jsonx.Obj, error) {
	if ct := c.GetHeader("Content-Type"); ct != "" {
		mt, _, err := mime.ParseMediaType(ct)
		if err != nil {
			return nil, apperr.New(http.StatusUnsupportedMediaType, "Invalid Content-Type")
		}
		switch mt {
		case "application/json", "application/merge-patch+json":
		default:
			return nil, apperr.New(http.StatusUnsupportedMediaType, "Unsupported Content-Type "+mt+"; use application/json or application/merge-patch+json")
		}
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

// IsJSONPatch reports whether the request uses a JSON Patch media type.
func IsJSONPatch(c *gin.Context) bool {
	mt, _, _ := mime.ParseMediaType(c.GetHeader("Content-Type"))
	return mt == "application/json-patch+json" || mt == "application/json-patch-query+json"
}
