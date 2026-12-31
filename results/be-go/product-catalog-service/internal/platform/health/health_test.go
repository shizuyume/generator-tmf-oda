package health

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

// base is a database that answers after a while, or with a fault.
type base struct {
	mu    sync.Mutex
	slow  time.Duration
	fault error
}

func (b *base) is(slow time.Duration, fault error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.slow, b.fault = slow, fault
}

func (b *base) ping(ctx context.Context) error {
	b.mu.Lock()
	slow, fault := b.slow, b.fault
	b.mu.Unlock()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(slow):
		return fault
	}
}

func probe(t *testing.T) (*base, *atomic.Bool, func() (int, time.Duration)) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	b, stopping, e := &base{}, &atomic.Bool{}, gin.New()
	register(e, &pulse{ping: b.ping}, "svc", stopping.Load)
	return b, stopping, func() (int, time.Duration) {
		w, begin := httptest.NewRecorder(), time.Now()
		e.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/ready", nil))
		return w.Code, time.Since(begin)
	}
}

// A database that is busy is there; one that says no is not, at once; and a copy that is asked to stop says so even when
// that happened while the database was asked.
func TestReady(t *testing.T) {
	db, stopping, ready := probe(t)
	for _, c := range []struct {
		what   string
		slow   time.Duration
		fault  error
		want   int
		within time.Duration
	}{
		{"slow from the start: it is waited for", 400 * time.Millisecond, nil, http.StatusOK, time.Second},
		{"busy, and it has answered a moment ago", 1500 * time.Millisecond, nil, http.StatusOK, time.Second},
		{"gone", 0, errors.New("refused"), http.StatusServiceUnavailable, 200 * time.Millisecond},
		{"back", 0, nil, http.StatusOK, 200 * time.Millisecond},
	} {
		db.is(c.slow, c.fault)
		if code, took := ready(); code != c.want || took > c.within {
			t.Errorf("%s: %d after %v", c.what, code, took)
		}
	}
	db.is(100*time.Millisecond, nil)
	time.AfterFunc(20*time.Millisecond, func() { stopping.Store(true) })
	if code, _ := ready(); code != http.StatusServiceUnavailable {
		t.Errorf("asked to stop meanwhile: %d", code)
	}
}

// Asked every two seconds, as deploy/ has it: a database that takes long for every answer keeps the copy in, and one that
// has fallen silent takes it out within five seconds and lets it in again when it is back.
func TestReadyAtThePaceOfDeploy(t *testing.T) {
	const period = 2 * time.Second
	t.Run("busy", func(t *testing.T) {
		t.Parallel()
		db, _, ready := probe(t)
		ready()
		db.is(1500*time.Millisecond, nil)
		for range 3 {
			if code, took := ready(); code != http.StatusOK || took > time.Second {
				t.Errorf("busy: %d after %v", code, took)
			}
			time.Sleep(period)
		}
	})
	t.Run("silent", func(t *testing.T) {
		t.Parallel()
		db, _, ready := probe(t)
		ready()
		db.is(time.Hour, nil)
		begin := time.Now()
		for next := time.NewTicker(period); ; {
			<-next.C
			if code, _ := ready(); code != http.StatusOK {
				break
			}
			if time.Since(begin) > 10*time.Second {
				break
			}
		}
		if took := time.Since(begin); took > 5*time.Second {
			t.Errorf("out after %v", took)
		}
		db.is(0, nil)
		if code, _ := ready(); code != http.StatusOK {
			t.Errorf("back: %d", code)
		}
	})
}
