// Package ssrf guards outbound HTTP calls to caller-supplied URLs (callbacks,
// hub listeners) against server-side request forgery.
package ssrf

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"syscall"
	"time"
)

// ErrBlocked is returned (wrapped) when a URL or resolved address is refused.
var ErrBlocked = errors.New("ssrf: destination not allowed")

// Config controls which destinations are reachable.
type Config struct {
	AllowHTTP    bool // permit plain http (default https only)
	AllowPrivate bool // permit loopback/private/link-local/... addresses (development)
	// AllowedNets are private networks whose hosts may be called, e.g. 10.20.0.0/16.
	// Loopback and link-local addresses (cloud metadata) stay refused even inside one.
	AllowedNets  []netip.Prefix
	AllowedHosts []string      // exact hosts or "*.example.com"; empty = any public host
	Timeout      time.Duration // whole-request timeout; default 10s
}

// ValidateURL checks that raw is an absolute http(s) URL without userinfo
// whose host passes the allowlist. IP literals are checked here too; hostnames
// are checked on the resolved address at dial time by NewClient.
func ValidateURL(raw string, cfg Config) error {
	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("%w: invalid URL", ErrBlocked)
	}
	switch {
	case !u.IsAbs() || u.Host == "" || u.Hostname() == "":
		return fmt.Errorf("%w: URL must be absolute", ErrBlocked)
	case u.Scheme != "https" && !(u.Scheme == "http" && cfg.AllowHTTP):
		return fmt.Errorf("%w: scheme %q not allowed", ErrBlocked, u.Scheme)
	case u.User != nil:
		return fmt.Errorf("%w: userinfo not allowed", ErrBlocked)
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if len(cfg.AllowedHosts) > 0 && !hostAllowed(host, cfg.AllowedHosts) {
		return fmt.Errorf("%w: host %q not in allowlist", ErrBlocked, host)
	}
	if ip, err := netip.ParseAddr(host); err == nil && refused(cfg, ip) {
		return fmt.Errorf("%w: address %s", ErrBlocked, ip)
	}
	return nil
}

func hostAllowed(host string, allow []string) bool {
	for _, a := range allow {
		a = strings.TrimSuffix(strings.ToLower(a), ".")
		if host == a || (strings.HasPrefix(a, "*.") && strings.HasSuffix(host, a[1:])) {
			return true
		}
	}
	return false
}

var extraBlocked = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"), // CGNAT
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("240.0.0.0/4"), // reserved + broadcast
}

var nat64 = netip.MustParsePrefix("64:ff9b::/96")

func refused(cfg Config, ip netip.Addr) bool {
	if cfg.AllowPrivate || !blocked(ip) {
		return false
	}
	ip = ip.Unmap()
	if ip.IsLoopback() || ip.IsUnspecified() || ip.IsLinkLocalUnicast() || ip.IsMulticast() {
		return true
	}
	for _, n := range cfg.AllowedNets {
		if n.Contains(ip) {
			return false
		}
	}
	return true
}

func blocked(ip netip.Addr) bool {
	ip = ip.Unmap()
	if nat64.Contains(ip) { // judge the embedded IPv4 destination
		b := ip.As16()
		ip = netip.AddrFrom4([4]byte(b[12:]))
	}
	if !ip.IsValid() || ip.IsLoopback() || ip.IsPrivate() || ip.IsUnspecified() ||
		ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsInterfaceLocalMulticast() || ip.IsMulticast() {
		return true
	}
	for _, p := range extraBlocked {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

// control runs after DNS resolution, so it sees the real destination IP and
// is immune to DNS rebinding between validation and connect.
func control(cfg Config) func(network, address string, _ syscall.RawConn) error {
	return func(_, address string, _ syscall.RawConn) error {
		if cfg.AllowPrivate {
			return nil
		}
		ap, err := netip.ParseAddrPort(address)
		if err != nil {
			return fmt.Errorf("%w: unparsable address %q", ErrBlocked, address)
		}
		if refused(cfg, ap.Addr()) {
			return fmt.Errorf("%w: address %s", ErrBlocked, ap.Addr())
		}
		return nil
	}
}

type guard struct {
	base http.RoundTripper
	cfg  Config
}

func (g guard) RoundTrip(r *http.Request) (*http.Response, error) {
	if err := ValidateURL(r.URL.String(), g.cfg); err != nil {
		return nil, err
	}
	return g.base.RoundTrip(r)
}

// NewClient returns an http.Client that validates every request URL, refuses
// blocked addresses at dial time, ignores proxy env vars (a proxy would hide
// the real destination) and does not follow redirects.
func NewClient(cfg Config) *http.Client {
	if cfg.Timeout <= 0 {
		cfg.Timeout = 10 * time.Second
	}
	d := &net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second, Control: control(cfg)}
	tr := &http.Transport{
		Proxy:                 nil,
		DialContext:           d.DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          100,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: cfg.Timeout,
		ExpectContinueTimeout: time.Second,
	}
	return &http.Client{
		Timeout:       cfg.Timeout,
		Transport:     guard{base: tr, cfg: cfg},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}
