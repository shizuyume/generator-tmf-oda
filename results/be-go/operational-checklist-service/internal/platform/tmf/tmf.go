// Package tmf holds TM Forum conventions shared by all resources: hrefs, ref
// versions, the event envelope and the decimal type.
package tmf

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Href builds "/<basePath>/<segment>/<id>".
func Href(basePath, segment, id string) string {
	return "/" + strings.Trim(basePath, "/") + "/" + segment + "/" + url.PathEscape(id)
}

// NextVersion bumps a "major.minor" version: minor by default, major when a
// required property was cleared. An unparseable version restarts at 1.0.
func NextVersion(old string, major bool) string {
	parts := strings.SplitN(old, ".", 2)
	ma, err1 := strconv.Atoi(parts[0])
	mi := 0
	var err2 error
	if len(parts) == 2 {
		mi, err2 = strconv.Atoi(parts[1])
	}
	if err1 != nil || err2 != nil {
		return "1.0"
	}
	if major {
		return fmt.Sprintf("%d.0", ma+1)
	}
	return fmt.Sprintf("%d.%d", ma, mi+1)
}

// Envelope is the TMF event structure delivered to brokers and hub listeners.
type Envelope struct {
	EventID       string                     `json:"eventId"`
	EventTime     time.Time                  `json:"eventTime"`
	EventType     string                     `json:"eventType"`
	CorrelationID string                     `json:"correlationId,omitempty"`
	Type          string                     `json:"@type,omitempty"`
	Event         map[string]json.RawMessage `json:"event"`
}

// NewEnvelope wraps a resource representation under its camel-case name.
func NewEnvelope(id, eventType, correlationID string, at time.Time, resourceKey string, resource any, v5 bool) (Envelope, error) {
	data, err := json.Marshal(resource)
	if err != nil {
		return Envelope{}, err
	}
	e := Envelope{EventID: id, EventTime: at.UTC(), EventType: eventType, CorrelationID: correlationID,
		Event: map[string]json.RawMessage{resourceKey: data}}
	if v5 {
		e.Type = eventType
	}
	return e, nil
}

// Decimal is an exact decimal number, stored as SQL numeric and written as a
// JSON number. It avoids float rounding for amounts.
type Decimal string

// UnmarshalJSON accepts a JSON number.
func (d *Decimal) UnmarshalJSON(b []byte) error {
	if len(b) > 0 && b[0] == '"' {
		return fmt.Errorf("decimal must be a number")
	}
	var n json.Number
	if err := json.Unmarshal(b, &n); err != nil {
		return fmt.Errorf("decimal must be a number")
	}
	if _, err := strconv.ParseFloat(n.String(), 64); err != nil {
		return fmt.Errorf("decimal must be a number")
	}
	*d = Decimal(n.String())
	return nil
}

// Problem says why the number does not fit a numeric(precision, scale) column;
// "" when it does. The database would round it without a word.
func (d Decimal) Problem(precision, scale int) string {
	mant, exp, _ := strings.Cut(strings.ToLower(strings.TrimPrefix(string(d), "-")), "e")
	e, err := strconv.Atoi(strings.TrimPrefix(exp, "+"))
	if exp != "" && err != nil {
		return "is out of range"
	}
	whole, frac, _ := strings.Cut(mant, ".")
	digits := strings.TrimRight(whole+frac, "0")
	if strings.Trim(digits, "0") == "" {
		return ""
	}
	point := len(whole) + e // position of the decimal point within the digits
	if len(digits)-point > scale {
		return fmt.Sprintf("must have at most %d decimals", scale)
	}
	if point-(len(whole+frac)-len(strings.TrimLeft(whole+frac, "0"))) > precision-scale {
		return "is out of range"
	}
	return ""
}

// MarshalJSON writes the number without quotes.
func (d Decimal) MarshalJSON() ([]byte, error) {
	if _, err := strconv.ParseFloat(string(d), 64); err != nil {
		return nil, fmt.Errorf("invalid decimal %q", string(d))
	}
	return []byte(d), nil
}

// Scan implements sql.Scanner.
func (d *Decimal) Scan(src any) error {
	switch v := src.(type) {
	case nil:
		*d = ""
	case []byte:
		*d = Decimal(v)
	case string:
		*d = Decimal(v)
	case float64:
		*d = Decimal(strconv.FormatFloat(v, 'f', -1, 64))
	case int64:
		*d = Decimal(strconv.FormatInt(v, 10))
	default:
		return fmt.Errorf("cannot scan %T into Decimal", src)
	}
	return nil
}

// Value implements driver.Valuer.
func (d Decimal) Value() (driver.Value, error) { return string(d), nil }
