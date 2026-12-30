package cli

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"tmfoda/internal/config"
	"tmfoda/internal/domain"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
)

// stock is a small list of a component; the cases change it.
const stock = `{"apiVersion":"capabilities/v1","component":"stock","title":"Stok","language":"id","source":{"spec":"tmf687/4.0.0"},
"revision":"0123456789abcdef","basePath":"/tmf-api/stock/v4",
"resources":{"productStock":{"title":"Stok barang","nameField":"name","path":"/productStock","fields":{"name":{"type":"text","title":"Nama"}}}},
"events":{"stock.productStock.changed":{"title":"Stok barang berubah","resource":"productStock","eventType":"ProductStockAttributeValueChangeEvent","exchange":"stock.events","permission":"stock:productStock:read"}},
"actions":{"stock.productStock.release":{"title":"Lepas stok","resource":"productStock","kind":"change","from":["accepted"],"to":"done",
  "call":{"method":"POST","path":"/productStock/{record}/release"},"input":{"record":{"type":"reference","title":"Stok barang","to":"stock.productStock","required":true}},
  "output":{"record":{"type":"record","title":"Stok barang","to":"stock.productStock"}},"refusals":[],"undo":{"never":"Tidak bisa."},"permission":"stock:productStock:release"}},
"queries":{"stock.productStock.find":{"title":"Cari stok barang","resource":"productStock","call":{"method":"GET","path":"/productStock"},"filters":["name"],"permission":"stock:productStock:list"}}}`

func writeFile(t *testing.T, dir, name, text string) string {
	t.Helper()
	p := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

// What changed is told, and exit code 8 says that something breaks: of everything, or of what is used.
func TestCapabilitiesDiff(t *testing.T) {
	dir := t.TempDir()
	old := writeFile(t, dir, "old.json", stock)
	gone := writeFile(t, dir, "gone.json", strings.Replace(stock, `"stock.productStock.find":{"title":"Cari stok barang"`, `"stock.productStock.search":{"title":"Cari stok"`, 1))
	titled := writeFile(t, dir, "titled.json", strings.Replace(stock, `"title":"Stok",`, `"title":"Gudang",`, 1))
	used := writeFile(t, dir, "used.json", `{"actions":{"stock.productStock.release":["record"]},"flows":{"laporan":{"queries":{"stock.productStock.find":[]}}}}`)
	unused := writeFile(t, dir, "unused.json", `{"actions":{"stock.productStock.release":["record"]}}`)
	other := writeFile(t, dir, "other.json", strings.Replace(stock, `"component":"stock"`, `"component":"order"`, 1))
	for _, c := range []struct {
		what string
		args []string
		code int
		out  []string
	}{
		{"the same list", []string{old, old}, ExitOK, []string{"stock: nothing changed"}},
		{"a title", []string{old, titled}, ExitOK, []string{"stock: 0 breaking, 0 to look at, 1 safe", `  safe      title "Stok" → "Gudang"`}},
		{"a search that is gone", []string{old, gone}, ExitBreaking, []string{
			"stock: 1 breaking, 0 to look at, 1 safe", "  breaking  search stock.productStock.find: gone", "  safe      search stock.productStock.search: new"}},
		{"a search that is gone, and a flow uses it", []string{old, gone, "--used", used}, ExitBreaking, []string{
			"stock: 1 breaking, 0 to look at, 0 safe", "  breaking  search stock.productStock.find: gone  (flows: laporan)"}},
		{"a search that is gone, and nothing uses it", []string{old, gone, "--used", unused}, ExitOK, []string{"stock: nothing that is used changed"}},
		{"the lists of two components", []string{old, other}, ExitBadArgs, nil},
		{"a file that is not there", []string{old, filepath.Join(dir, "none.json")}, ExitBadArgs, nil},
		{"what is used, not as the orchestrator says it", []string{old, gone, "--used", old}, ExitBadArgs, nil},
	} {
		code, out, stderr := run(t, append([]string{"capabilities", "diff"}, c.args...)...)
		if code != c.code {
			t.Errorf("%s: exit %d, want %d: %s %s", c.what, code, c.code, out, stderr)
			continue
		}
		if c.out != nil && strings.TrimRight(out, "\n") != strings.Join(c.out, "\n") {
			t.Errorf("%s:\n%s", c.what, out)
		}
	}
	code, out, _ := run(t, "capabilities", "diff", old, gone, "--json")
	var said struct {
		Component string
		Changes   []struct{ Class, What string }
	}
	if err := json.Unmarshal([]byte(out), &said); err != nil || code != ExitBreaking || said.Component != "stock" || len(said.Changes) != 2 || said.Changes[0].Class != "breaking" {
		t.Errorf("as JSON: %d %v %s", code, err, out)
	}
}

// A running service is asked what it can do, with the key of whoever asks.
func TestCapabilitiesDiffOfAService(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/tmf-api/stock/v4/capabilities" || r.Header.Get("X-API-Key") != "the-key-of-the-test" {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(stock))
	}))
	defer srv.Close()
	old := writeFile(t, t.TempDir(), "old.json", stock)
	t.Setenv("STOCK_KEY", "the-key-of-the-test")
	if code, out, stderr := run(t, "capabilities", "diff", old, srv.URL+"/tmf-api/stock/v4", "--key-env", "STOCK_KEY"); code != ExitOK || !strings.Contains(out, "nothing changed") {
		t.Errorf("%d %s %s", code, out, stderr)
	}
	if code, _, stderr := run(t, "capabilities", "diff", srv.URL+"/tmf-api/stock/v4/capabilities", old, "--key-env", "STOCK_KEY"); code != ExitOK {
		t.Errorf("the address of the list itself: %d %s", code, stderr)
	}
	if code, _, stderr := run(t, "capabilities", "diff", old, srv.URL+"/tmf-api/stock/v4", "--key-env", "NO_SUCH_KEY_HERE"); code != ExitFailure || !strings.Contains(stderr, "401") {
		t.Errorf("without the key: %d %s", code, stderr)
	}
}

// Lists that do not fit capabilities/v1, or name what is not in them, are told.
func TestCapabilitiesCheck(t *testing.T) {
	good, err := os.ReadFile("../describe/testdata/parts.capabilities.json")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	writeFile(t, dir, "api/parts/capabilities.json", string(good))
	if code, out, stderr := run(t, "capabilities", "check", filepath.Join(dir, "api")); code != ExitOK || !strings.Contains(out, "1 lists, 0 wrong") {
		t.Errorf("a right one: %d %s %s", code, out, stderr)
	}
	writeFile(t, dir, "api/other/capabilities.json", string(good))
	broken := writeFile(t, dir, "broken.json", strings.Replace(string(good), `"emits": ["parts.shelf.changed"`, `"emits": ["parts.shelf.moved"`, 1))
	code, out, _ := run(t, "capabilities", "check", filepath.Join(dir, "api"), broken)
	if code != ExitPlanError || !strings.Contains(out, "api/other/capabilities.json: this is the list of parts") || !strings.Contains(out, "parts.shelf.moved, which is not in the list") ||
		!strings.Contains(out, "3 lists, 2 wrong") {
		t.Errorf("wrong ones: %d\n%s", code, out)
	}
	if code, _, _ := run(t, "capabilities", "check", filepath.Join(dir, "none")); code != ExitBadArgs {
		t.Errorf("a file that is not there: %d", code)
	}
}

// A solution whose lists break those of the last run stops with exit code 8 and writes nothing, unless that is
// accepted; a component that is taken out takes what it could do with it.
func TestSolutionBreaking(t *testing.T) {
	dir := t.TempDir()
	data := filepath.Join(repoRoot, "generators", "be-go", "internal", "domain", "testdata")
	abs := func(name string) string {
		p, err := filepath.Abs(filepath.Join(data, name))
		if err != nil {
			t.Fatal(err)
		}
		return filepath.ToSlash(p)
	}
	buy := `{"id":"buy","title":"Pengadaan","kind":"domain","file":"` + abs("procurement.domain.yaml") + `","exchange":"buy.events"}`
	check := `{"id":"check","title":"Pemeriksaan","kind":"domain","file":"` + abs("inspection.domain.yaml") + `","exchange":"check.events"}`
	model := func(components ...string) string {
		return writeFile(t, dir, "model.json", `{"apiVersion":"oda-solution-model/v1","name":"demo","language":"id","port":4800,"broker":"none","components":[`+
			strings.Join(components, ",")+`]}`)
	}
	out := filepath.Join(dir, "backend")
	if code, _, stderr := run(t, "solution", "--model", model(buy, check), "--out", out); code != ExitOK {
		t.Fatalf("%d %s", code, stderr)
	}
	code, _, stderr := run(t, "solution", "--model", model(buy), "--out", out, "--dry-run")
	if code != ExitBreaking || !strings.Contains(stderr, "  check: gone") || !strings.Contains(stderr, "--accept-breaking") {
		t.Errorf("a component taken out, planned: %d %s", code, stderr)
	}
	if code, _, stderr = run(t, "solution", "--model", model(buy), "--out", out); code != ExitBreaking {
		t.Errorf("a component taken out: %d %s", code, stderr)
	}
	if _, err := os.Stat(filepath.Join(out, "api", "check", "capabilities.json")); err != nil {
		t.Errorf("something was written: %v", err)
	}
	code, stdout, stderr := run(t, "solution", "--model", model(buy), "--out", out, "--accept-breaking", "--json")
	var report struct{ Gone, Warnings []string }
	if err := json.Unmarshal([]byte(stdout), &report); err != nil || code != ExitOK || strings.Join(report.Gone, ",") != "check" || !slices.Contains(report.Warnings, "check: breaks: gone") {
		t.Errorf("accepted: %d %v %s %s", code, err, stdout, stderr)
	}
	if code, _, stderr := run(t, "solution", "--model", model(buy, check), "--out", out); code != ExitOK {
		t.Errorf("a component that comes back breaks nothing: %d %s", code, stderr)
	}
	writeFile(t, out, "api/check/capabilities.json", "{")
	if code, _, stderr := run(t, "solution", "--model", model(buy, check), "--out", out); code != ExitPlanError || !strings.Contains(stderr, "cannot be compared") {
		t.Errorf("a list that cannot be read: %d %s", code, stderr)
	}
	if code, _, stderr := run(t, "solution", "--model", model(buy, check), "--out", out, "--accept-breaking", "--force"); code != ExitOK {
		t.Errorf("a list that cannot be read, and breaking is accepted: %d %s", code, stderr)
	}
}

// A name of a TMF API that nobody can be kept from seeing stops generate, and all of them are told at once.
func TestNamesNeeded(t *testing.T) {
	doc, err := ir.Load("../ir/testdata/parts.bridge.json")
	if err != nil {
		t.Fatal(err)
	}
	doc.IR.Meta.Component = "parts"
	if err := domain.LoadBehavior("../domain/testdata/parts.behavior.yaml", doc); err != nil {
		t.Fatal(err)
	}
	c, err := gen.Build(doc)
	if err != nil {
		t.Fatal(err)
	}
	m := &solutionModel{Components: []modelComponent{{ID: "parts", Title: "Barang"}}}
	list, madeUp, unnamed := m.described(config.Config{Names: "../describe/testdata/names", Dir: "."})
	if _, err := list(doc, c); err != nil {
		t.Fatal(err)
	}
	err = unnamed("", nil, nil, nil)
	var coded *exitError
	if !errors.As(err, &coded) || coded.code != ExitPlanError || !strings.Contains(err.Error(), "parts, in ../describe/testdata/names/tmf900.yaml: PartBillItem") {
		t.Errorf("%v", err)
	}
	if len(madeUp()) != 0 {
		t.Errorf("made up: %q", madeUp())
	}
	dir := t.TempDir()
	for _, name := range []string{"common.yaml", "tmf900.yaml"} {
		text, err := os.ReadFile(filepath.Join("../describe/testdata/names", name))
		if err != nil {
			t.Fatal(err)
		}
		if name == "tmf900.yaml" {
			text = append(text, "  PartBillItem: { title: { id: Rincian, en: Item } }\n"...)
		}
		writeFile(t, dir, name, string(text))
	}
	list, _, unnamed = m.described(config.Config{Names: dir})
	if _, err := list(doc, c); err != nil {
		t.Fatal(err)
	}
	if err := unnamed("", nil, nil, nil); err != nil {
		t.Errorf("every name is there: %v", err)
	}
}

// What the file of names of an API lacks is printed as names/v1, to be filled in.
func TestCapabilitiesNames(t *testing.T) {
	needBridge(t)
	dir := t.TempDir()
	cfg := writeFile(t, dir, "tmfoda.yaml", "names: names\ntmfgenRoot: "+filepath.ToSlash(absOr(filepath.Join(repoRoot, "generators")))+"\n")
	code, out, stderr := run(t, "--config", cfg, "capabilities", "names", spec736)
	if code != ExitOK || !strings.Contains(out, "spec: tmf736\n") || !strings.Contains(out, "  PartyRevSharingAlgorithm:\n    title: { id: \"\", en: \"\" } # needed\n") {
		t.Fatalf("%d %s\n%s", code, stderr, out)
	}
	code, all, _ := run(t, "--config", cfg, "capabilities", "names", spec736, "--all")
	if code != ExitOK || len(all) <= len(out) || !strings.Contains(all, "    fields:\n") {
		t.Errorf("--all: %d\n%s", code, all)
	}
}
