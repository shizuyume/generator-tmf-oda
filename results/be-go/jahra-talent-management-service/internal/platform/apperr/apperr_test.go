package apperr

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"

	"example.com/tmf/jahra-talent-management-service/internal/platform/jsonx"
)

func render(err error) (int, Body) { return renderFor(context.Background(), err) }

func renderFor(ctx context.Context, err error) (int, Body) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/", nil).WithContext(ctx)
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
	var errs jsonx.Errs
	errs.Add("policy[1].id", "must be a string")
	if code, b = render(Problems(422, &errs)); code != 422 || b.Message != "policy[1].id must be a string" || len(b.Errors) != 1 || b.Errors[0].Path != "policy[1].id" {
		t.Fatalf("problems: %d %+v", code, b)
	}
	for sqlstate, want := range map[string]int{"22001": 400, "22021": 400, "23505": 409, "40P01": 503, "57014": 503, "53300": 503, "42601": 500} {
		if code, b = render(Internal(fmt.Errorf("wrap: %w", &pgconn.PgError{Code: sqlstate, Message: "secret detail"}))); code != want || strings.Contains(b.Message, "secret") {
			t.Errorf("%s: %d %+v", sqlstate, code, b)
		}
	}
	if code, _ = render(Internal(context.Canceled)); code != 499 {
		t.Fatalf("caller left: %d", code)
	}
	left, leave := context.WithCancel(context.Background())
	leave()
	for status, want := range map[int]int{503: 499, 500: 500, 401: 401} { // a fault is a fault, whoever waits
		if code, _ = renderFor(left, New(status, "x")); code != want {
			t.Errorf("%d after the caller left: %d", status, code)
		}
	}
	if _, b = render(Validation([]string{"a is required", "b must be a string"})); b.Message != "a is required; b must be a string" {
		t.Fatalf("validation: %+v", b)
	}
}
