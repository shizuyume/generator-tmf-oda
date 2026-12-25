//go:build integration

package app

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"example.com/tmf/inspection/internal/platform/auth"
	"example.com/tmf/inspection/internal/platform/files"
	"example.com/tmf/inspection/internal/platform/runtime"
)

// shot is a picture of w×h pixels, blue with a red corner at the top left.
func shot(w, h int) image.Image {
	m := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := range w * h {
		x, y, c := i%w, i/w, color.RGBA{B: 255, A: 255}
		if x < w/2 && y < h/2 {
			c = color.RGBA{R: 255, A: 255}
		}
		m.Set(x, y, c)
	}
	return m
}

// fromCamera is a JPEG as a phone writes it: with the place in it, and lying on its side
// when way says so.
func fromCamera(t *testing.T, m image.Image, way byte) string {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, m, nil); err != nil {
		t.Fatal(err)
	}
	exif := append([]byte("Exif\x00\x00II*\x00\x08\x00\x00\x00\x01\x00\x12\x01\x03\x00\x01\x00\x00\x00"), way, 0, 0, 0, 0, 0, 0, 0)
	exif = append(exif, "GPS 6.2088 S 106.8456 E"...)
	head := binary.BigEndian.AppendUint16([]byte{0xff, 0xd8, 0xff, 0xe1}, uint16(len(exif)+2))
	return string(head) + string(exif) + b.String()[2:]
}

func asPNG(t *testing.T, m image.Image) string {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

// stored puts a PNG in the store as the service does it.
func (w *world) stored(tx *gorm.DB, owner files.Owner, png string) (*files.File, error) {
	ctx := context.Background()
	c, err := w.d.Files.Receive(ctx, files.Rule{Accept: []string{"image/png"}}, strings.NewReader(png))
	if err != nil {
		return nil, err
	}
	defer c.Close()
	return w.d.Files.Put(ctx, tx, owner, "a.png", "per-work", c)
}

// get opens an address as it is in a record.
func (w *world) get(login, address string, headers ...string) *httptest.ResponseRecorder {
	return w.do(login, "GET", strings.TrimPrefix(address, base), "", headers...)
}

// contents are the files in the folder of the service.
func (w *world) contents() []string {
	w.t.Helper()
	found, err := filepath.Glob(filepath.Join(w.d.Config.FilesDir, "*", "*"))
	if err != nil {
		w.t.Fatal(err)
	}
	return found
}

const asJPEG, asOther = "image/jpeg", "application/octet-stream"

func TestFilesPhotoOfARecord(t *testing.T) {
	w := people(t)
	seen := w.do("ana", "GET", "/person/per-work", "").Header().Get("ETag")
	sent := fromCamera(t, shot(60, 40), 6) // held upright, so the picture is 40 wide
	rec := w.do("ana", "PUT", "/person/per-work/photo", sent, "Content-Type", asJPEG, "If-Match", seen)
	address, _ := object(rec)["photo"].(string)
	if rec.Code != 200 || !strings.HasPrefix(address, base+"/file/") || object(rec)["name"] != "Wawan Petugas" || rec.Header().Get("ETag") == seen {
		t.Fatalf("%d %v %s", rec.Code, rec.Header(), rec.Body)
	}
	if got := w.want(200, "ana", "GET", "/person/per-work", ""); got["photo"] != address {
		t.Errorf("the record: %v", got)
	}
	if n := w.count(`SELECT count(*) FROM outbox WHERE event_type = 'PersonAttributeValueChangeEvent' AND resource_id = 'per-work' AND payload::text LIKE ?`, "%"+address+"%"); n != 1 {
		t.Errorf("%d events", n)
	}

	got := w.get("wawan", address) // public: whoever is signed in
	picture, err := jpeg.Decode(bytes.NewReader(got.Body.Bytes()))
	if got.Code != 200 || err != nil {
		t.Fatalf("%d %v", got.Code, err)
	}
	if size := picture.Bounds().Size(); size != image.Pt(40, 60) {
		t.Errorf("it is %v", size)
	}
	if r, _, b, _ := picture.At(30, 10).RGBA(); r < 0xc000 || b > 0x4000 { // top left has become top right
		t.Error("it is not turned the way it was taken")
	}
	if s := got.Body.String(); strings.Contains(s, "GPS") || strings.Contains(s, "Exif") {
		t.Error("it still says where it was taken")
	}
	for name, want := range map[string]string{"Content-Type": "image/jpeg", "Content-Disposition": `inline; filename=photo.jpg`, "X-Content-Type-Options": "nosniff",
		"Cache-Control": "private, no-cache", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox"} {
		if h := got.Header().Values(name); len(h) != 1 || h[0] != want {
			t.Errorf("%s: %q", name, h)
		}
	}
	if again := w.get("wawan", address, "If-None-Match", got.Header().Get("ETag")); again.Code != 304 || again.Body.Len() != 0 {
		t.Errorf("a second time: %d", again.Code)
	}
	if part := w.get("wawan", address, "Range", "bytes=0-1"); part.Code != 206 || part.Body.String() != "\xff\xd8" {
		t.Errorf("a part: %d %q", part.Code, part.Body)
	}

	// replaced, by somebody who has seen the record as it is now
	w.want(412, "ana", "PUT", "/person/per-work/photo", asPNG(t, shot(8, 8)), "Content-Type", asOther, "If-Match", seen)
	w.want(412, "ana", "DELETE", "/person/per-work/photo", "", "If-Match", seen)
	second, _ := w.want(200, "ana", "PUT", "/person/per-work/photo", asPNG(t, shot(8, 8)), "Content-Type", asOther)["photo"].(string)
	if got := w.get("wawan", second); got.Code != 200 || got.Header().Get("Content-Type") != "image/png" || got.Header().Get("Content-Disposition") != "inline; filename=photo.png" {
		t.Errorf("the second one: %d %v", got.Code, got.Header())
	}
	if got := w.get("ana", address); got.Code != 404 {
		t.Errorf("the first one: %d", got.Code)
	}

	// and taken away
	if got := w.want(200, "ana", "DELETE", "/person/per-work/photo", ""); got["photo"] != nil || got["id"] != "per-work" {
		t.Errorf("%v", got)
	}
	if got := w.get("ana", second); got.Code != 404 {
		t.Errorf("the second one: %d", got.Code)
	}
	version := w.do("ana", "GET", "/person/per-work", "").Header().Get("ETag")
	if rec := w.do("ana", "DELETE", "/person/per-work/photo", ""); rec.Code != 200 || rec.Header().Get("ETag") != version {
		t.Errorf("there is none to take away: %d", rec.Code)
	}
	// nothing else reaches it
	if got := w.want(200, "ana", "PATCH", "/person/per-work", `{"photo":"made-up"}`); got["photo"] != nil {
		t.Errorf("%v", got)
	}
}

func TestFilesRefused(t *testing.T) {
	w := start(t, func(d runtime.Deps) auth.Verifier { return byHeader{d} }, map[string]string{"FILE_MAX_BYTES": "3145728", "BODY_LIMIT_BYTES": "1024"})
	put := func(status int, problem, content string) {
		t.Helper()
		rec := w.do("ana", "PUT", "/person/per-work/photo", content, "Content-Type", asJPEG)
		if got, _ := object(rec)["problem"].(string); rec.Code != status || got != problem {
			t.Errorf("%d, wanted %d %s: %s", rec.Code, status, problem, rec.Body)
		}
	}
	jpg := fromCamera(t, shot(16, 16), 1)
	put(400, "file-type", "MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00 a program called photo.jpg")
	put(400, "file-type", "GIF89a\x01\x00\x01\x00\x00\x00\x00;")
	put(400, "file-type", "%PDF-1.7 which others may send")
	put(400, "file-type", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")
	put(400, "file-type", jpg[:200]) // the beginning of one
	put(400, "file-type", "\xff\xd8\xff\xe0 only looks like one")
	put(400, "file-type", "")
	put(413, "file-size", jpg+strings.Repeat("x", 2048<<10)) // more than maxSizeKb
	put(413, "file-size", jpg+strings.Repeat("x", 3<<20))    // more than FILE_MAX_BYTES
	unknown := httptest.NewRequest("PUT", base+"/person/per-work/photo", io.MultiReader(strings.NewReader(jpg), strings.NewReader(strings.Repeat("x", 3<<20))))
	unknown.Header.Set("Content-Type", asJPEG)
	unknown.Header.Set("X-Login", "ana")
	rec := httptest.NewRecorder()
	if w.e.ServeHTTP(rec, unknown); unknown.ContentLength != -1 || rec.Code != 413 || object(rec)["problem"] != "file-size" {
		t.Errorf("as much, without saying so: %d %s", rec.Code, rec.Body)
	}
	if n := w.count(`SELECT count(*) FROM stored_file`); n != 0 || len(w.contents()) != 0 {
		t.Errorf("%d rows and %q are left of that", n, w.contents())
	}
	put(200, "", jpg+strings.Repeat("x", 2047<<10))
	if n := w.count(`SELECT max(size) FROM stored_file`); n > 10<<10 {
		t.Errorf("%d bytes are kept of what is no picture", n)
	}
}

func TestFilesOnlyForWhoMaySeeTheRecord(t *testing.T) {
	w := people(t)
	if rec := w.do("wawan", "PUT", "/person/per-other/photo", asPNG(t, shot(8, 8)), "Content-Type", asOther); rec.Code != 403 {
		t.Errorf("somebody else's photo: %d %s", rec.Code, rec.Body)
	}
	if rec := w.do("wawan", "DELETE", "/person/per-other/photo", ""); rec.Code != 403 {
		t.Errorf("somebody else's photo: %d %s", rec.Code, rec.Body)
	}
	w.want(404, "ana", "PUT", "/person/nobody/photo", asPNG(t, shot(8, 8)), "Content-Type", asOther)

	address, _ := w.want(200, "ana", "PUT", "/person/per-other/photo", asPNG(t, shot(8, 8)), "Content-Type", asOther)["photo"].(string)
	if rec := w.get("", address); rec.Code != 401 {
		t.Errorf("not signed in: %d", rec.Code)
	}
	// a file of something that is not shown to everybody
	var hidden *files.File
	err := w.d.DB.Transaction(func(tx *gorm.DB) (err error) {
		hidden, err = w.stored(tx, files.Owner{Collection: "inspectionPhoto", Record: "made-up", Field: "foto"}, asPNG(t, shot(9, 9)))
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	none := "00000000-0000-4000-8000-000000000000"
	for _, login := range []string{"wawan", "ana"} {
		got, missing := w.get(login, "/file/"+hidden.ID), w.get(login, "/file/"+none)
		if got.Code != 404 || missing.Code != 404 || strings.ReplaceAll(got.Body.String(), hidden.ID, none) != missing.Body.String() {
			t.Errorf("%s: %d %s, but for one that is not there %d %s", login, got.Code, got.Body, missing.Code, missing.Body)
		}
	}
	// it goes with its record
	if rec := w.get("wawan", address); rec.Code != 200 {
		t.Fatalf("%d", rec.Code)
	}
	w.exec(`UPDATE person SET deleted_at = now() WHERE id = 'per-other'`)
	if rec := w.get("wawan", address); rec.Code != 404 {
		t.Errorf("of a deleted record: %d", rec.Code)
	}
}

func TestFilesOwnPhoto(t *testing.T) {
	w := people(t)
	address, _ := w.want(200, "wawan", "PUT", "/me/photo", fromCamera(t, shot(16, 16), 1), "Content-Type", asJPEG)["photo"].(string)
	if rec := w.get("oki", address); rec.Code != 200 {
		t.Fatalf("%q: %d", address, rec.Code)
	}
	if got := w.want(200, "wawan", "GET", "/access", ""); at(got, "user.photo") != address {
		t.Errorf("%v", got)
	}
	if got := w.want(200, "wawan", "GET", "/me", ""); at(got, "user.photo") != address {
		t.Errorf("%v", got)
	}
	if rec := w.do("wawan", "PUT", "/me/photo", "%PDF-1.7", "Content-Type", asJPEG); rec.Code != 400 || object(rec)["problem"] != "file-type" {
		t.Errorf("the rule of the attribute: %d %s", rec.Code, rec.Body)
	}
	if by := w.count(`SELECT count(*) FROM stored_file WHERE created_by = 'per-work' AND record_id = 'per-work' AND field = 'photo' AND collection = 'person'`); by != 1 {
		t.Errorf("%d", by)
	}
	if rec := w.do("wawan", "DELETE", "/me/photo", ""); rec.Code != 204 {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
	if got := w.want(200, "wawan", "GET", "/me", ""); at(got, "user.photo") != nil {
		t.Errorf("%v", got)
	}
}

// aged makes a content as old as one that was sent two days ago.
func aged(t *testing.T, path string) {
	t.Helper()
	old := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(path, old, old); err != nil {
		t.Fatal(err)
	}
}

// tidied lets two copies of the service clean up at the same time.
func (w *world) tidied() {
	w.t.Helper()
	last := filepath.Join(w.d.Config.FilesDir, "incoming", "half") // it comes to this one last
	if err := os.WriteFile(last, []byte("x"), 0o600); err != nil {
		w.t.Fatal(err)
	}
	aged(w.t, last)
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan error)
	go func() { done <- w.d.Files.Run(ctx, w.d.DB) }()
	go func() { done <- files.New(w.d.Config.FilesDir, w.d.Config.FileMaxBytes).Run(ctx, w.d.DB) }()
	for end := time.Now().Add(10 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		if _, err := os.Stat(last); err != nil {
			break
		}
		if time.Now().After(end) {
			w.t.Error("what never arrived completely is still there")
			break
		}
	}
	stop()
	if err := errors.Join(<-done, <-done); err != nil {
		w.t.Error(err)
	}
}

func TestFilesCleanedUp(t *testing.T) {
	w := people(t)
	same := asPNG(t, shot(10, 10))
	put := func(id, content string) string {
		t.Helper()
		address, _ := w.want(200, "ana", "PUT", "/person/"+id+"/photo", content, "Content-Type", asOther)["photo"].(string)
		return address
	}
	mine, theirs := put("per-work", same), put("per-other", same)
	put("per-check", asPNG(t, shot(11, 11)))
	kept := put("per-check", asPNG(t, shot(12, 12)))
	if n := len(w.contents()); n != 3 {
		t.Fatalf("%d contents for three different pictures", n)
	}
	w.want(200, "ana", "DELETE", "/person/per-work/photo", "")

	// what was sent, or removed, a moment ago stays
	w.tidied()
	if n := len(w.contents()); n != 3 || w.count(`SELECT count(*) FROM stored_file`) != 4 {
		t.Errorf("%d contents are left", n)
	}
	for _, path := range w.contents() {
		aged(t, path)
	}
	w.tidied()
	if n := len(w.contents()); n != 3 {
		t.Errorf("%d contents are left, although it was only removed a moment ago", n)
	}
	w.exec(`UPDATE stored_file SET deleted_at = deleted_at - interval '2 days'`)
	w.tidied()
	if n := len(w.contents()); n != 2 || w.count(`SELECT count(*) FROM stored_file`) != 2 {
		t.Errorf("%d contents are left, not the two that somebody has", n)
	}
	for address, want := range map[string]int{mine: 404, theirs: 200, kept: 200} {
		if rec := w.get("wawan", address); rec.Code != want {
			t.Errorf("%s: %d, wanted %d", address, rec.Code, want)
		}
	}

	// an empty database next to a full folder is a mistake
	w.exec(`DELETE FROM stored_file`)
	w.tidied()
	if n := len(w.contents()); n != 2 {
		t.Errorf("%d contents are left", n)
	}
}

// Somebody sends a picture whose content is just about to be cleaned up.
func TestFilesCleaningUpWaitsForWhoStoresTheSame(t *testing.T) {
	w := people(t)
	same := asPNG(t, shot(10, 10))
	w.want(200, "ana", "PUT", "/person/per-other/photo", asPNG(t, shot(9, 9)), "Content-Type", asOther)
	w.want(200, "ana", "PUT", "/person/per-work/photo", same, "Content-Type", asOther)
	first := w.contents()
	w.want(200, "ana", "DELETE", "/person/per-work/photo", "")
	w.exec(`UPDATE stored_file SET deleted_at = deleted_at - interval '2 days' WHERE deleted_at IS NOT NULL`)
	for _, path := range first {
		aged(t, path)
	}
	var again *files.File
	err := w.d.DB.Transaction(func(tx *gorm.DB) (err error) {
		again, err = w.stored(tx, files.Owner{Collection: "person", Record: "per-work", Field: "photo"}, same)
		if err == nil {
			w.tidied() // it cannot see the new row yet
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	content, err := w.d.Files.Open(again)
	if err != nil {
		t.Fatalf("the content is gone: %v", err)
	}
	_ = content.Close()
}

// Many send the same at once: there is one content, and everybody has it.
func TestFilesSameContentAtOnce(t *testing.T) {
	w := people(t)
	who := []string{"per-admin", "per-check", "per-work", "per-other"}
	for round := range 5 {
		same := asPNG(t, shot(20+round, 20))
		for i, rec := range atOnce(4, func(i int) *httptest.ResponseRecorder {
			return w.do("ana", "PUT", "/person/"+who[i]+"/photo", same, "Content-Type", asOther)
		}) {
			address, _ := object(rec)["photo"].(string)
			if got := w.get("wawan", address); rec.Code != 200 || got.Code != 200 {
				t.Errorf("%s: %d %s, then %d", who[i], rec.Code, rec.Body, got.Code)
			}
		}
		if n := len(w.contents()); n != round+1 {
			t.Errorf("%d contents after %d pictures", n, round+1)
		}
	}
}

// Copy is what a new round of a form does with the photos of the one before.
func TestFilesCopied(t *testing.T) {
	w := people(t)
	ctx := context.Background()
	address, _ := w.want(200, "ana", "PUT", "/person/per-work/photo", asPNG(t, shot(10, 10)), "Content-Type", asOther)["photo"].(string)
	id := filepath.Base(address)
	owner := files.Owner{Collection: "inspectionPhoto", Record: "pho-1", Field: "foto"}
	var twin *files.File
	if err := w.d.DB.Transaction(func(tx *gorm.DB) (err error) {
		twin, err = w.d.Files.Copy(ctx, tx, id, owner, "per-work")
		return err
	}); err != nil || twin.ID == id || twin.Record != "pho-1" || twin.Name != "photo.png" || twin.Size == 0 {
		t.Fatalf("%+v %v", twin, err)
	}
	w.want(200, "ana", "DELETE", "/person/per-work/photo", "")
	found, err := w.d.Files.Find(ctx, w.d.DB, twin.ID)
	if err != nil || found == nil || found.SHA256 != twin.SHA256 {
		t.Fatalf("%+v %v", found, err)
	}
	if n := len(w.contents()); n != 1 {
		t.Errorf("%d contents", n)
	}
	if _, err := w.d.Files.Copy(ctx, w.d.DB, id, owner, "per-work"); err == nil || !strings.Contains(err.Error(), "404") {
		t.Errorf("a file that was removed: %v", err)
	}
}

// A file that is not public is for whoever may read its record.
func TestFilesNotPublic(t *testing.T) {
	w := people(t)
	address, _ := w.want(200, "ana", "PUT", "/site/site-a/plan", "%PDF-1.7 a plan", "Content-Type", asOther)["plan"].(string)
	got := w.get("ana", address)
	if got.Code != 200 || got.Body.String() != "%PDF-1.7 a plan" || got.Header().Get("Content-Disposition") != "attachment; filename=plan.pdf" {
		t.Fatalf("%q: %d %v %s", address, got.Code, got.Header(), got.Body)
	}
	none := "00000000-0000-4000-8000-000000000000"
	id := address[strings.LastIndex(address, "/")+1:]
	hidden, missing := w.get("wawan", address), w.get("wawan", "/file/"+none)
	if hidden.Code != 404 || strings.ReplaceAll(hidden.Body.String(), id, none) != missing.Body.String() {
		t.Errorf("%d %s, but for one that is not there %d %s", hidden.Code, hidden.Body, missing.Code, missing.Body)
	}
	if rec := w.do("wawan", "PUT", "/site/site-a/plan", "%PDF-1.7", "Content-Type", asOther); rec.Code != 403 {
		t.Errorf("%d", rec.Code)
	}
}

// What somebody is to do stays as it is once they have begun, the file that says so as well.
func TestFilesOfWorkThatHasBegun(t *testing.T) {
	w := people(t)
	put := func(status int, problem any) {
		t.Helper()
		rec := w.do("ana", "PUT", "/inspection/ins-1/letter", "%PDF-1.7 a letter", "Content-Type", asOther)
		if rec.Code != status || object(rec)["problem"] != problem {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
	}
	put(200, nil)
	address, _ := w.want(200, "wawan", "GET", "/inspection/ins-1", "")["letter"].(string)
	if got := w.get("wawan", address); got.Code != 200 || got.Body.String() != "%PDF-1.7 a letter" {
		t.Errorf("%d %s", got.Code, got.Body)
	}
	w.want(200, "wawan", "POST", "/inspection/ins-1/start", "")
	put(409, "status")
	if rec := w.do("ana", "DELETE", "/inspection/ins-1/letter", ""); rec.Code != 409 {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
	if got := w.get("wawan", address); got.Code != 200 {
		t.Errorf("%d %s", got.Code, got.Body)
	}
}

// The files of a form that is in use stay as they are, like the form itself.
func TestFilesOfAFormInUse(t *testing.T) {
	w := people(t)
	png := asPNG(t, shot(8, 8))
	put := func(status int, problem any) {
		t.Helper()
		rec := w.do("ana", "PUT", "/sheetVersion/ver-door-1/cover", png, "Content-Type", asOther)
		if rec.Code != status || object(rec)["problem"] != problem {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
	}
	w.exec(`UPDATE sheet_version SET status = 'Published' WHERE id = 'ver-door-1'`)
	put(409, "status")
	w.exec(`UPDATE sheet_version SET status = 'Draft' WHERE id = 'ver-door-1'`)
	put(200, nil)
	w.exec(`UPDATE sheet_version SET status = 'Published' WHERE id = 'ver-door-1'`)
	if rec := w.do("ana", "DELETE", "/sheetVersion/ver-door-1/cover", ""); rec.Code != 409 {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
}
