package files

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"example.com/tmf/jahra-talent-management-service/internal/platform/httpsec"
)

// slowly is a sender with a bad connection.
type slowly struct{ left int }

func (s *slowly) Read(p []byte) (int, error) {
	if s.left == 0 {
		return 0, io.EOF
	}
	s.left--
	time.Sleep(60 * time.Millisecond)
	return copy(p, "a part of it "), nil
}

func TestDeadlineOfAFile(t *testing.T) {
	gin.SetMode(gin.TestMode)
	e := gin.New()
	e.Use(ByKind(httpsec.Deadline(100*time.Millisecond), Deadline(5*time.Second)))
	e.POST("/", func(c *gin.Context) {
		got, err := io.ReadAll(c.Request.Body)
		if err != nil || c.Request.Context().Err() != nil {
			c.Status(http.StatusServiceUnavailable)
			return
		}
		c.String(http.StatusOK, "%d", strings.Count(string(got), "part"))
	})
	srv := httptest.NewUnstartedServer(e)
	srv.Config.ReadTimeout, srv.Config.WriteTimeout = 100*time.Millisecond, 100*time.Millisecond
	srv.Start()
	defer srv.Close()
	for kind, want := range map[string]string{"image/jpeg": "200 5", "application/json": "no answer in time"} {
		got := "no answer in time"
		if res, err := http.Post(srv.URL, kind, &slowly{left: 5}); err == nil {
			body, _ := io.ReadAll(res.Body)
			_ = res.Body.Close()
			if res.StatusCode == http.StatusOK {
				got = "200 " + string(body)
			}
		}
		if got != want {
			t.Errorf("%s: %s, not %s", kind, got, want)
		}
	}
}
