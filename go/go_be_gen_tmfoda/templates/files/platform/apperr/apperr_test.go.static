package apperr

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func render(err error) (int, Body) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
	Write(c, err)
	var b Body
	_ = json.Unmarshal(w.Body.Bytes(), &b)
	return w.Code, b
}

func TestWrite(t *testing.T) {
	code, b := render(NotFound("Thing", "42"))
	if code != 404 || b.Code != "404" || b.Status != "404" || b.Reason != "Not Found" || b.Message != "Thing 42 not found" {
		t.Fatalf("404: %d %+v", code, b)
	}
	code, b = render(errors.New("pq: password authentication failed"))
	if code != 500 || b.Message != "Internal Server Error" {
		t.Fatalf("500 must not leak the cause: %d %+v", code, b)
	}
	code, _ = render(&http.MaxBytesError{Limit: 1})
	if code != 413 {
		t.Fatalf("413: %d", code)
	}
	if _, b = render(Validation([]string{"a is required", "b must be a string"})); b.Message != "a is required; b must be a string" {
		t.Fatalf("validation: %+v", b)
	}
}
