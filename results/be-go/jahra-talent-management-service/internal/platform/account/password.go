package account

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
	"example.com/tmf/jahra-talent-management-service/internal/platform/jsonx"
)

// What a hash costs: argon2id with 19 MiB and two passes, as OWASP recommends. Every
// hash says what it was made with, so these can go up and the older ones stay valid.
const (
	memoryKiB = 19 * 1024
	passes    = 2
	lanes     = 1
	saltBytes = 16
	keyBytes  = 32
)

// hashesAtOnce keeps a flood of sign-ins from eating up the memory.
const hashesAtOnce = 4

// longest is how many characters a password may have.
const longest = 128

// nobody stands in for the hash of a person who has none.
var nobody = kept(make([]byte, saltBytes), make([]byte, keyBytes))

// hash is how a password is kept.
func hash(password string) string {
	salt := make([]byte, saltBytes)
	_, _ = rand.Read(salt) // it never fails
	return kept(salt, argon2.IDKey([]byte(password), salt, passes, memoryKiB, lanes, keyBytes))
}

// kept writes a hash as a PHC string.
func kept(salt, key []byte) string {
	b64 := base64.RawStdEncoding.EncodeToString
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, memoryKiB, passes, lanes, b64(salt), b64(key))
}

// matches reports whether hash was made from password. Without a hash the answer is no,
// after the same work.
func matches(hash, password string) bool {
	known := hash != ""
	if !known {
		hash = nobody
	}
	part := strings.Split(hash, "$") // "", argon2id, v=…, m=…,t=…,p=…, salt, key
	if len(part) != 6 || part[1] != "argon2id" || part[2] != "v="+strconv.Itoa(argon2.Version) {
		return false
	}
	var m, t uint32
	var p uint8
	if _, err := fmt.Sscanf(part[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil || t == 0 || p == 0 {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(part[4])
	if err != nil {
		return false
	}
	key, err := base64.RawStdEncoding.DecodeString(part[5])
	if err != nil || len(key) < 16 {
		return false
	}
	return subtle.ConstantTimeCompare(argon2.IDKey([]byte(password), salt, t, m, p, uint32(len(key))), key) == 1 && known
}

// weak says why next cannot be the password of login; nil when it can.
func (s *Service) weak(next, current, login string) error {
	var errs jsonx.Errs
	switch n := utf8.RuneCountInString(next); {
	case n < s.cfg.MinLength:
		errs.AddCode("password", "min-length", map[string]string{"min": strconv.Itoa(s.cfg.MinLength)}, "must be at least %d characters long", s.cfg.MinLength)
	case n > longest:
		errs.AddCode("password", "max-length", map[string]string{"max": strconv.Itoa(longest)}, "must be at most %d characters long", longest)
	case next == current:
		errs.AddCode("password", "same", nil, "must not be the current one")
	case normal(next) == normal(login):
		errs.AddCode("password", "login", nil, "must not be the login")
	default:
		return nil
	}
	e := apperr.Problems(http.StatusBadRequest, &errs)
	e.Problem = "password-weak"
	return e
}

// readable is a password to read out or to copy from a piece of paper: 74 bits, without
// letters and digits that look alike.
func readable() string {
	const alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
	var out strings.Builder
	for n := 0; n < 15; {
		b := make([]byte, 1)
		_, _ = rand.Read(b)
		if int(b[0]) >= 256/len(alphabet)*len(alphabet) {
			continue // else the first letters would come more often
		}
		if n > 0 && n%5 == 0 {
			out.WriteByte('-')
		}
		out.WriteByte(alphabet[int(b[0])%len(alphabet)])
		n++
	}
	return out.String()
}
