package config

import (
	"strings"
	"testing"
)

func TestLoadDefaultsAndValidation(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://u:p@localhost:5432/db")
	t.Setenv("AUTH_MODE", "none")
	t.Setenv("BROKER", "none")
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if c.ListDefaultLimit != 20 || c.ListMaxLimit != 1000 || c.BodyLimitBytes != 1<<20 {
		t.Fatalf("defaults: %+v", c)
	}

	t.Setenv("AUTH_MODE", "apikey")
	t.Setenv("API_KEY", "")
	t.Setenv("CORS_ORIGINS", "*")
	t.Setenv("CORS_CREDENTIALS", "true")
	t.Setenv("PORT", "abc")
	_, err = Load()
	if err == nil {
		t.Fatal("want error")
	}
	for _, want := range []string{"API_KEY is required", "CORS_CREDENTIALS", "PORT must be an integer"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error lacks %q: %v", want, err)
		}
	}
}
