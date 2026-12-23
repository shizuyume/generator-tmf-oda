package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseAppliesDefaults(t *testing.T) {
	cfg, err := Parse([]byte("profile: enterprise\nmessaging:\n  provider: kafka\n"))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Profile != "enterprise" || cfg.Messaging.Provider != "kafka" {
		t.Fatalf("explicit values lost: %+v", cfg)
	}
	if cfg.RefStrategy != "table" || cfg.Auth.Mode != "apikey" || cfg.Node != "node" {
		t.Fatalf("defaults not applied: %+v", cfg)
	}
}

func TestParseOverrides(t *testing.T) {
	cfg, err := Parse([]byte(`
overrides:
  MeasurementCollectionJob.performanceIndicatorGroupSpecification:
    tableName: measurement_collection_job_pi_group_spec
portRange: [5000, 5100]
`))
	if err != nil {
		t.Fatal(err)
	}
	got := cfg.Overrides["MeasurementCollectionJob.performanceIndicatorGroupSpecification"].TableName
	if got != "measurement_collection_job_pi_group_spec" || cfg.PortRange[1] != 5100 {
		t.Fatalf("cfg = %+v", cfg)
	}
}

func TestParseRejects(t *testing.T) {
	cases := map[string]string{
		"unknown key":       "profle: tmf-openapi\n",
		"bad enum":          "refStrategy: inline\n",
		"bad broker":        "messaging:\n  provider: nats\n",
		"table too long":    "overrides:\n  A.b:\n    tableName: " + strings.Repeat("a", 64) + "\n",
		"port out of range": "portRange: [80, 90]\n",
		"bad module prefix": "modulePrefix: Example.com/X\n",
	}
	for name, src := range cases {
		if _, err := Parse([]byte(src)); err == nil {
			t.Errorf("%s: want error for %q", name, src)
		}
	}
}

func TestLoadMissing(t *testing.T) {
	missing := filepath.Join(t.TempDir(), FileName)
	cfg, err := Load(missing, false)
	if err != nil || cfg.Profile != "tmf-openapi" {
		t.Fatalf("implicit missing file: cfg=%+v err=%v", cfg, err)
	}
	if _, err := Load(missing, true); err == nil {
		t.Fatal("explicit missing file must fail")
	}
}

func TestLoadResolvesDir(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, FileName)
	if err := os.WriteFile(p, []byte("tmfgenRoot: ../gen\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(p, true)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := cfg.Path(cfg.TmfgenRoot), filepath.Join(dir, "..", "gen"); got != want {
		t.Fatalf("Path = %q, want %q", got, want)
	}
}
