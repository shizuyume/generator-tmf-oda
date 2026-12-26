package broker

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

var _ Publisher = Noop{}

func TestRetryable(t *testing.T) {
	transient := errors.New("db down")
	tests := []struct {
		name         string
		err          error
		retries, max int
		want         bool
	}{
		{"nil error", nil, 0, 3, false},
		{"transient first try", transient, 0, 3, true},
		{"transient last retry", transient, 2, 3, true},
		{"exhausted", transient, 3, 3, false},
		{"no retries configured", transient, 0, 0, false},
		{"permanent", ErrPermanent, 0, 3, false},
		{"wrapped permanent", fmt.Errorf("bad payload: %w", ErrPermanent), 0, 3, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := Retryable(tt.err, tt.retries, tt.max); got != tt.want {
				t.Fatalf("Retryable = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestNoop(t *testing.T) {
	var n Noop
	if err := n.Publish(context.Background(), "t", Message{ID: "1"}); err != nil {
		t.Fatal(err)
	}
	if err := n.Close(); err != nil {
		t.Fatal(err)
	}
}
