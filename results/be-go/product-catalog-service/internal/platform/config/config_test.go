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
	t.Setenv("TRUSTED_PROXIES", "10.0.0.0/8, nonsense")
	_, err = Load()
	if err == nil {
		t.Fatal("want error")
	}
	for _, want := range []string{"API_KEY is required", "CORS_CREDENTIALS", "PORT must be an integer", `TRUSTED_PROXIES: "nonsense"`} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error lacks %q: %v", want, err)
		}
	}
}

func TestLoadAccess(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://u:p@localhost:5432/db")
	t.Setenv("BROKER", "none")
	fails := func(want string) {
		t.Helper()
		if _, err := Load(); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("want %q, got %v", want, err)
		}
	}
	t.Setenv("AUTH_MODE", "apikey")
	t.Setenv("API_KEY", "short")
	fails("at least 16 characters")
	t.Setenv("API_KEY", "long-enough-for-anyone")
	t.Setenv("API_KEY_PREVIOUS", "short")
	fails("at least 16 characters")

	t.Setenv("AUTH_MODE", "jwt")
	t.Setenv("JWT_JWKS_URL", "https://idp/jwks")
	t.Setenv("JWT_ISSUER", "https://idp")
	t.Setenv("JWT_AUDIENCE", "svc")
	fails("RBAC_FILE is required")
	t.Setenv("RBAC_FILE", "none")
	t.Setenv("WEBHOOK_ALLOWED_CIDRS", "10.20.0.0/16,10.1.1.1")
	c, err := Load()
	if err != nil || len(c.WebhookNets) != 2 || c.WebhookNets[1].Bits() != 32 {
		t.Fatalf("%v %+v", err, c)
	}
}
