// Package numbers gives records their numbers: CHK-20270131-0001. Two records never
// get the same one, and a number whose transaction fails is used by the next.
package numbers

import (
	"context"
	"fmt"
	"strings"
	"time"
	_ "time/tzdata" // a small container knows no zones

	"gorm.io/gorm"
)

// Zone is a time zone by its name. One that does not exist stops the program at its
// start; the generator has looked it up before.
func Zone(name string) *time.Location {
	zone, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return zone
}

// Next is the next number of a pattern such as "CHK-{yyyy}{MM}{dd}-{0000}" at now,
// which has the time zone the dates in it are meant in. There are at least as many digits
// as zeros. Whoever wants a number of the same series waits until tx has ended, so this
// belongs right before the record is written.
func Next(ctx context.Context, tx *gorm.DB, pattern string, now time.Time) (string, error) {
	// what is left of the pattern is the series, for example CHK-20270131-{0000}
	series := strings.NewReplacer("{yyyy}", now.Format("2006"), "{yy}", now.Format("06"), "{MM}", now.Format("01"), "{dd}", now.Format("02")).Replace(pattern)
	before, rest, _ := strings.Cut(series, "{")
	zeros, after, _ := strings.Cut(rest, "}")
	if zeros == "" || strings.Trim(zeros, "0") != "" {
		return "", fmt.Errorf("numbers: %q has no place for the number, such as {000}", pattern)
	}
	var n int64
	err := tx.WithContext(ctx).Raw(`INSERT INTO "number_series" AS s ("name", "last") VALUES (?, 1)
		ON CONFLICT ("name") DO UPDATE SET "last" = s."last" + 1 RETURNING "last"`, series).Scan(&n).Error
	if err != nil {
		return "", fmt.Errorf("numbers: %w", err)
	}
	return fmt.Sprintf("%s%0*d%s", before, len(zeros), n, after), nil
}
