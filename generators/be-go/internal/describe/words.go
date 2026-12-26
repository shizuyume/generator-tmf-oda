package describe

import (
	"strings"
	"unicode"
)

// words are the sentences a list needs beside the names, in one language. %s is the name of a
// kind of record as it stands inside of a sentence, %f that of a field.
type words struct {
	created, changed, stateChanged, deleted, find, create string
	add, subtract, setTo, change, make, append            string
	done, reason, takeBack, isUndo                        string
}

var sentences = map[string]words{
	"id": {
		created: "%S dibuat", changed: "%S berubah", stateChanged: "Status %s berubah", deleted: "%S dihapus", find: "Cari %s", create: "Buat %s",
		add: "Menambah %f pada %s", subtract: "Mengurangi %f pada %s", setTo: "Mengubah status %s menjadi %v", change: "Mengubah %s", make: "Membuat %s", append: "Menambah %f pada %s",
		done: "Nomor pelaksanaan", reason: "Alasan", takeBack: "Batalkan: %v", isUndo: "Ini sendiri sudah pembatalan",
	},
	"en": {
		created: "%S created", changed: "%S changed", stateChanged: "%S status changed", deleted: "%S deleted", find: "Find %s", create: "New %s",
		add: "Adds to the %f of the %s", subtract: "Takes away from the %f of the %s", setTo: "Moves the %s on to %v", change: "Changes the %s", make: "Makes a %s", append: "Adds to the %f of the %s",
		done: "Number of what was done", reason: "Reason", takeBack: "Take back: %v", isUndo: "This takes something back already",
	},
}

// say fills a sentence: %S and %s are a kind of record, %f a field, %v anything else.
func say(sentence, record, field, value string) string {
	return strings.NewReplacer("%S", record, "%s", inside(record), "%f", inside(field), "%v", value).Replace(sentence)
}

// inside is a name in the middle of a sentence: Tagihan → tagihan, but SKU stays.
func inside(s string) string {
	r := []rune(s)
	if len(r) > 1 && unicode.IsUpper(r[0]) && unicode.IsLower(r[1]) {
		r[0] = unicode.ToLower(r[0])
	}
	return string(r)
}

// spoken makes words of the name of an attribute or a value nobody has named: requestedStartDate →
// Requested start date. It is better than nothing, and the generator says that it is all there is.
func spoken(name string) string {
	var b strings.Builder
	for i, r := range strings.NewReplacer(".", " ", "_", " ", "-", " ").Replace(name) {
		if unicode.IsUpper(r) && i > 0 {
			b.WriteByte(' ')
		}
		b.WriteRune(unicode.ToLower(r))
	}
	s := []rune(strings.Join(strings.Fields(b.String()), " "))
	if len(s) > 0 {
		s[0] = unicode.ToUpper(s[0])
	}
	return string(s)
}
