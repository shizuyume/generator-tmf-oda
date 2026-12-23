package gen

import (
	"os"
	"path/filepath"
	"testing"

	"tmfoda/internal/ir"
)

// TestSweepCorpus builds every bridge document in $TMFODA_SWEEP_DIR (written by
// scripts/sweep.sh). It is the Go counterpart of tmfgen's sweep-emit gate.
func TestSweepCorpus(t *testing.T) {
	dir := os.Getenv("TMFODA_SWEEP_DIR")
	if dir == "" {
		t.Skip("TMFODA_SWEEP_DIR not set")
	}
	files, _ := filepath.Glob(filepath.Join(dir, "*.json"))
	ok := 0
	for _, f := range files {
		if st, _ := os.Stat(f); st.Size() == 0 {
			continue
		}
		doc, err := ir.Load(f)
		if err != nil {
			t.Errorf("%s: %v", filepath.Base(f), err)
			continue
		}
		if _, err := Build(doc); err != nil {
			t.Errorf("%s: %v", filepath.Base(f), err)
			continue
		}
		ok++
	}
	t.Logf("%d/%d documents build", ok, len(files))
}
