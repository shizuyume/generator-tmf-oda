package tmf

import (
	"encoding/json"
	"testing"
	"time"
)

func TestHrefAndVersion(t *testing.T) {
	if h := Href("/tmf-api/x/v5/", "thing", "a b"); h != "/tmf-api/x/v5/thing/a%20b" {
		t.Fatalf("href = %s", h)
	}
	cases := map[[2]string]string{{"1.0", ""}: "1.1", {"1.9", "major"}: "2.0", {"x", ""}: "1.0", {"3", ""}: "3.1"}
	for in, want := range cases {
		if got := NextVersion(in[0], in[1] == "major"); got != want {
			t.Errorf("NextVersion(%v) = %s, want %s", in, got, want)
		}
	}
}

func TestDecimal(t *testing.T) {
	var d Decimal
	if err := json.Unmarshal([]byte(`12.50`), &d); err != nil || d != "12.50" {
		t.Fatalf("d=%q err=%v", d, err)
	}
	if err := json.Unmarshal([]byte(`"12"`), &d); err == nil {
		t.Fatal("string accepted")
	}
	out, _ := json.Marshal(struct{ D Decimal }{"3.14"})
	if string(out) != `{"D":3.14}` {
		t.Fatalf("marshal = %s", out)
	}
	_ = d.Scan([]byte("1.25"))
	if v, _ := d.Value(); v != "1.25" {
		t.Fatalf("value = %v", v)
	}
}

func TestEnvelope(t *testing.T) {
	e, err := NewEnvelope("e1", "ThingCreateEvent", "c1", time.Unix(0, 0), "thing", map[string]string{"id": "1"}, true)
	if err != nil || e.Type != "ThingCreateEvent" || string(e.Event["thing"]) != `{"id":"1"}` {
		t.Fatalf("%+v %v", e, err)
	}
}

func TestDecimalProblem(t *testing.T) {
	for d, want := range map[Decimal]string{
		"0": "", "12.30": "", "12.3000": "", "-9999999999999999.99": "", "1e3": "", "125e-2": "", "0.00": "",
		"0.005": "must have at most 2 decimals", "1.234": "must have at most 2 decimals", "1e-3": "must have at most 2 decimals",
		"10000000000000000": "is out of range", "1e300": "is out of range",
	} {
		if got := d.Problem(18, 2); got != want {
			t.Errorf("%s: %q, want %q", d, got, want)
		}
	}
}
