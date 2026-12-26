package plan

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// A portal is protected the same way whether nginx serves it (the portal's own deploy/nginx.conf) or the
// front door of a solution (platform/bff).
func TestPortalHeadersAreThoseOfNginx(t *testing.T) {
	conf, err := os.ReadFile("../../../fe-neudela/template/files/deploy/nginx.conf")
	if err != nil {
		t.Fatal(err)
	}
	door, err := os.ReadFile("../../templates/files/platform/bff/portal.go.static")
	if err != nil {
		t.Fatal(err)
	}
	written := map[string]string{}
	for _, m := range regexp.MustCompile(`(?m)^\t"([A-Z][A-Za-z-]+)":\s+"(.*)",$`).FindAllStringSubmatch(string(door), -1) {
		written[m[1]] = m[2]
	}
	n := 0
	for _, m := range regexp.MustCompile(`(?m)^\s*add_header ([A-Za-z-]+) "(.*)" always;`).FindAllStringSubmatch(string(conf), -1) {
		n++
		if written[m[1]] != m[2] {
			t.Errorf("%s: nginx says %q, the door %q", m[1], m[2], written[m[1]])
		}
	}
	if n == 0 || n != len(written) {
		t.Errorf("nginx.conf has %d headers, the door %d", n, len(written))
	}
	for _, cache := range regexp.MustCompile(`"(public, max-age[^"]*)"`).FindAllStringSubmatch(string(conf), -1) {
		if !strings.Contains(string(door), `"`+cache[1]+`"`) {
			t.Errorf("files whose name changes with their content are kept for %s by nginx only", cache[1])
		}
	}
}
