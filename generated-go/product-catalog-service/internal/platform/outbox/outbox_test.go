package outbox

import (
	"testing"
	"time"
)

func TestBackoff(t *testing.T) {
	cases := map[int]time.Duration{0: time.Second, 1: time.Second, 2: 2 * time.Second, 5: 16 * time.Second, 20: 5 * time.Minute}
	for in, want := range cases {
		if got := Backoff(in); got != want {
			t.Errorf("Backoff(%d) = %v, want %v", in, got, want)
		}
	}
}
