package files

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"example.com/tmf/jahra-talent-management-service/internal/platform/httpsec"
)

// ByKind lets file handle a request that brings a file, and text every other.
func ByKind(text, file gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		if kind := c.ContentType(); kind == "" || strings.HasSuffix(kind, "json") {
			text(c)
			return
		}
		file(c)
	}
}

// Deadline is that of httpsec for a request that brings a file. It may come over a slow
// connection, and the server waits for it as long.
func Deadline(d time.Duration) gin.HandlerFunc {
	within := httpsec.Deadline(d)
	return func(c *gin.Context) {
		end, conn := time.Now().Add(d), http.NewResponseController(c.Writer)
		_ = conn.SetReadDeadline(end)
		_ = conn.SetWriteDeadline(end.Add(10 * time.Second)) // there has to be time to answer
		within(c)
	}
}
