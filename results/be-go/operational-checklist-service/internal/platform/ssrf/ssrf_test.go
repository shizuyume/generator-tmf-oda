package ssrf

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
)

func TestValidateURL(t *testing.T) {
	tests := []struct {
		name string
		url  string
		cfg  Config
		ok   bool
	}{
		{"https public", "https://api.example.com/hook", Config{}, true},
		{"http denied by default", "http://api.example.com/hook", Config{}, false},
		{"http allowed", "http://api.example.com/hook", Config{AllowHTTP: true}, true},
		{"relative", "/hook", Config{}, false},
		{"no host", "https:///hook", Config{}, false},
		{"bad scheme", "ftp://api.example.com", Config{}, false},
		{"javascript", "javascript:alert(1)", Config{}, false},
		{"userinfo", "https://user:pw@api.example.com", Config{}, false},
		{"unparsable", "https://[::1", Config{}, false},
		{"allowlist hit", "https://hooks.example.com", Config{AllowedHosts: []string{"hooks.example.com"}}, true},
		{"allowlist case/dot", "https://HOOKS.example.com./x", Config{AllowedHosts: []string{"hooks.example.com"}}, true},
		{"allowlist miss", "https://evil.com", Config{AllowedHosts: []string{"hooks.example.com"}}, false},
		{"allowlist wildcard", "https://a.b.example.com", Config{AllowedHosts: []string{"*.example.com"}}, true},
		{"wildcard excludes apex", "https://example.com", Config{AllowedHosts: []string{"*.example.com"}}, false},
		{"wildcard suffix trick", "https://evilexample.com", Config{AllowedHosts: []string{"*.example.com"}}, false},
		{"loopback literal", "https://127.0.0.1/", Config{}, false},
		{"metadata literal", "https://169.254.169.254/latest", Config{}, false},
		{"ipv6 loopback", "https://[::1]/", Config{}, false},
		{"mapped v4", "https://[::ffff:10.0.0.1]/", Config{}, false},
		{"nat64 private", "https://[64:ff9b::a00:1]/", Config{}, false},
		{"private allowed", "https://10.0.0.1/", Config{AllowPrivate: true}, true},
		{"public literal", "https://93.184.216.34/", Config{}, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidateURL(tt.url, tt.cfg)
			if tt.ok != (err == nil) {
				t.Fatalf("ok=%v err=%v", tt.ok, err)
			}
			if err != nil && !errors.Is(err, ErrBlocked) {
				t.Fatalf("err %v does not wrap ErrBlocked", err)
			}
		})
	}
}

func TestDialControl(t *testing.T) {
	ctl := control(Config{})
	tests := []struct {
		addr string
		ok   bool
	}{
		{"127.0.0.1:80", false},
		{"10.1.2.3:443", false},
		{"172.16.0.1:443", false},
		{"192.168.1.1:443", false},
		{"169.254.169.254:80", false},
		{"100.64.0.1:443", false},
		{"0.0.0.0:80", false},
		{"224.0.0.1:80", false},
		{"255.255.255.255:80", false},
		{"[::1]:80", false},
		{"[fc00::1]:443", false},
		{"[fe80::1%eth0]:443", false},
		{"[::]:80", false},
		{"not-an-addr", false},
		{"93.184.216.34:443", true},
		{"[2606:2800:220:1::1]:443", true},
	}
	for _, tt := range tests {
		t.Run(tt.addr, func(t *testing.T) {
			if err := ctl("tcp", tt.addr, nil); tt.ok != (err == nil) {
				t.Fatalf("ok=%v err=%v", tt.ok, err)
			}
		})
	}
	if err := control(Config{AllowPrivate: true})("tcp", "127.0.0.1:80", nil); err != nil {
		t.Fatalf("AllowPrivate: %v", err)
	}
}

func TestAllowedNets(t *testing.T) {
	cfg := Config{AllowedNets: []netip.Prefix{netip.MustParsePrefix("10.20.0.0/16"), netip.MustParsePrefix("169.254.0.0/16"), netip.MustParsePrefix("127.0.0.0/8")}}
	for addr, ok := range map[string]bool{
		"10.20.3.4:443": true, "10.21.0.1:443": false, "169.254.169.254:80": false, "127.0.0.1:80": false, "93.184.216.34:443": true,
	} {
		if err := control(cfg)("tcp", addr, nil); ok != (err == nil) {
			t.Errorf("%s: %v", addr, err)
		}
	}
	if ValidateURL("https://10.20.3.4/cb", cfg) != nil || ValidateURL("https://127.0.0.1/cb", cfg) == nil {
		t.Error("address in the URL")
	}
}

func TestClient(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/redirect" {
			http.Redirect(w, r, "http://169.254.169.254/", http.StatusFound)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()
	port := srv.URL[strings.LastIndex(srv.URL, ":"):]

	strict := NewClient(Config{AllowHTTP: true})
	defer strict.CloseIdleConnections()
	for _, u := range []string{
		srv.URL,                      // 127.0.0.1 literal: rejected by URL guard
		"http://localhost" + port,    // hostname resolving to loopback: rejected at dial
		"http://10.0.0.1" + port,     // private
		"http://169.254.169.254/",    // cloud metadata
		"http://[::1]" + port,        // IPv6 loopback
		"https://localhost" + port,   // scheme ok, still loopback at dial
		"http://user:pw@example.com", // userinfo
	} {
		resp, err := strict.Get(u)
		if err == nil {
			resp.Body.Close()
			t.Fatalf("%s: expected error", u)
		}
		if !errors.Is(err, ErrBlocked) {
			t.Fatalf("%s: err %v does not wrap ErrBlocked", u, err)
		}
	}

	lax := NewClient(Config{AllowHTTP: true, AllowPrivate: true})
	defer lax.CloseIdleConnections()
	resp, err := lax.Get(srv.URL + "/redirect")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("redirect must not be followed, got %d", resp.StatusCode)
	}
}
