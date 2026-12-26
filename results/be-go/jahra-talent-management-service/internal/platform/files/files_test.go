package files

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/iotest"
	"time"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
)

var all = Rule{Accept: []string{"image/jpeg", "image/png", "application/pdf", "text/plain"}}

func problem(err error) string {
	var e *apperr.Error
	if errors.As(err, &e) {
		return e.Problem
	}
	return ""
}

// left is what is in the folder of the store.
func left(t *testing.T, s *Store) []string {
	t.Helper()
	found, err := filepath.Glob(filepath.Join(s.dir, "*", "*"))
	if err != nil {
		t.Fatal(err)
	}
	return found
}

func receive(t *testing.T, s *Store, content string) (*Content, []byte) {
	t.Helper()
	c, err := s.Receive(context.Background(), all, strings.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Close)
	data, err := os.ReadFile(c.temp)
	if err != nil || int64(len(data)) != c.Size {
		t.Fatalf("%d bytes, not %d: %v", len(data), c.Size, err)
	}
	return c, data
}

// flag is a picture that is different in every corner: what is shown, however it lies.
func flag() *image.RGBA {
	m := image.NewRGBA(image.Rect(0, 0, 48, 32))
	for i := range 48 * 32 {
		x, y := i%48, i/48
		c := color.RGBA{A: 255}
		if x >= 24 {
			c.R = 255
		}
		if y >= 16 {
			c.B = 255
		}
		m.Set(x, y, c)
	}
	return m
}

// lying is how a camera held in way stores a picture that is upright: upright shows it as
// before. The ways that turn to the side undo one another, the others themselves.
func lying(m image.Image, way int) image.Image {
	return upright{m, map[int]int{1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 8, 7: 7, 8: 6}[way]}
}

func exif(order binary.AppendByteOrder, way uint16) []byte {
	b := []byte("II*\x00")
	if order == binary.AppendByteOrder(binary.BigEndian) {
		b = []byte("MM\x00*")
	}
	b = order.AppendUint32(b, 8)
	b = order.AppendUint16(b, 2)
	b = append(order.AppendUint32(order.AppendUint16(order.AppendUint16(b, 0x010f), 2), 4), "Cam\x00"...) // who made the camera
	b = order.AppendUint16(order.AppendUint32(order.AppendUint16(order.AppendUint16(b, 0x0112), 3), 1), way)
	return append(b, "\x00\x00\x00\x00\x00\x00taken by Wawan at 6.2 S 106.8 E"...)
}

// encoded are the pictures as cameras write them.
func jpegOf(t *testing.T, m image.Image, segments ...[]byte) string {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, m, &jpeg.Options{Quality: 95}); err != nil {
		t.Fatal(err)
	}
	head := []byte{0xff, 0xd8}
	for _, s := range segments {
		head = append(binary.BigEndian.AppendUint16(append(head, 0xff, 0xe1), uint16(len(s)+2)), s...)
	}
	return string(head) + b.String()[2:]
}

func chunk(name string, data []byte) string {
	b := append(binary.BigEndian.AppendUint32(nil, uint32(len(data))), name...)
	b = append(b, data...)
	return string(binary.BigEndian.AppendUint32(b, crc32.ChecksumIEEE(b[4:])))
}

func pngOf(t *testing.T, m image.Image, extra string) string {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	const head = 8 + 25 // signature and IHDR
	return b.String()[:head] + extra + b.String()[head:]
}

func same(t *testing.T, what string, got, want image.Image) {
	t.Helper()
	if got.Bounds() != want.Bounds() {
		t.Errorf("%s: %v, not %v", what, got.Bounds(), want.Bounds())
		return
	}
	b := want.Bounds()
	for _, p := range []image.Point{{4, 4}, {b.Dx() - 5, 4}, {4, b.Dy() - 5}, {b.Dx() - 5, b.Dy() - 5}} {
		r, _, bl, _ := got.At(p.X, p.Y).RGBA()
		wr, _, wb, _ := want.At(p.X, p.Y).RGBA()
		if (r > 0x7fff) != (wr > 0x7fff) || (bl > 0x7fff) != (wb > 0x7fff) {
			t.Errorf("%s: another colour at %v", what, p)
		}
	}
}

func TestPicturesAreUprightAndSayNothingElse(t *testing.T) {
	s := New(t.TempDir(), 1<<20)
	for way := 1; way <= 8; way++ {
		m := lying(flag(), way)
		for name, content := range map[string]string{
			"JPEG":             jpegOf(t, m, append([]byte("Exif\x00\x00"), exif(binary.LittleEndian, uint16(way))...)),
			"JPEG, big endian": jpegOf(t, m, []byte("http://ns.adobe.com/xap/1.0/\x00by Wawan"), append([]byte("Exif\x00\x00"), exif(binary.BigEndian, uint16(way))...)) + "PK\x03\x04 hidden by Wawan",
			"PNG":              pngOf(t, m, chunk("tEXt", []byte("Author\x00Wawan"))+chunk("eXIf", exif(binary.BigEndian, uint16(way)))),
		} {
			c, data := receive(t, s, content)
			got, kind, err := image.Decode(bytes.NewReader(data))
			if err != nil || "image/"+kind != c.Type {
				t.Fatalf("%s: %s %v", name, kind, err)
			}
			same(t, name+", way "+string(rune('0'+way)), got, flag())
			if bytes.Contains(data, []byte("Wawan")) || bytes.Contains(data, []byte("Exif")) || bytes.Contains(data, []byte("eXIf")) {
				t.Errorf("%s: it still says where and by whom", name)
			}
		}
	}
	for _, odd := range [][]byte{nil, []byte("II*\x00"), []byte("II*\x00\xff\xff\xff\xff"), []byte("II*\x00\x08\x00\x00\x00\xff\xff"), exif(binary.LittleEndian, 9), exif(binary.LittleEndian, 0), []byte("no exif at all")} {
		if way := orientation(odd); way != 1 {
			t.Errorf("%q: %d", odd, way)
		}
	}
}

func TestTypeIsJudgedByTheContent(t *testing.T) {
	s := New(t.TempDir(), 1<<20)
	photo := Rule{Accept: []string{"image/jpeg"}}
	if _, err := s.Receive(context.Background(), photo, strings.NewReader("")); problem(err) != "file-type" {
		t.Errorf("nothing at all: %v", err)
	}
	for what, content := range map[string]string{
		"a program":   "MZ\x90\x00\x03\x00\x00\x00",
		"a page":      "<!DOCTYPE html><script>alert(1)</script>",
		"another one": pngOf(t, flag(), ""),
		"half of one": jpegOf(t, flag())[:400],
	} {
		sender := strings.NewReader(content + strings.Repeat("x", 100<<10))
		if c, err := s.Receive(context.Background(), photo, sender); problem(err) != "file-type" || sender.Len() > 0 {
			t.Errorf("%s: %+v %v, %d bytes not taken", what, c, err, sender.Len())
		}
	}
	if found := left(t, s); len(found) != 0 {
		t.Errorf("left: %q", found)
	}
	pdf := "%PDF-1.7\nas it is\n%%EOF"
	if c, data := receive(t, s, pdf); c.Type != "application/pdf" || string(data) != pdf {
		t.Errorf("%+v %q", c, data)
	}
}

func TestSizes(t *testing.T) {
	s := New(t.TempDir(), 4<<10)
	text := func(n int) io.Reader { return strings.NewReader(strings.Repeat("a", n)) }
	ctx := context.Background()
	for _, x := range []struct {
		kb, sent int
		want     string
	}{{0, 4 << 10, ""}, {0, 4<<10 + 1, "file-size"}, {1, 1 << 10, ""}, {1, 1<<10 + 1, "file-size"}, {100, 4<<10 + 1, "file-size"}} {
		c, err := s.Receive(ctx, Rule{Accept: []string{"text/plain"}, MaxKB: x.kb}, text(x.sent))
		if problem(err) != x.want || (err == nil) != (x.want == "") {
			t.Errorf("%d bytes with %d KB: %v", x.sent, x.kb, err)
		}
		if err == nil {
			c.Close()
		}
	}
	// the limit of the request says so in its own way
	w := httptest.NewRecorder()
	if _, err := s.Receive(ctx, all, http.MaxBytesReader(w, io.NopCloser(text(2000)), 1000)); problem(err) != "file-size" {
		t.Errorf("%v", err)
	}
	if found := left(t, s); len(found) != 0 {
		t.Errorf("left: %q", found)
	}
}

func TestSenderGivesUp(t *testing.T) {
	s := New(t.TempDir(), 1<<20)
	half := io.MultiReader(strings.NewReader(strings.Repeat("a", 5000)), iotest.ErrReader(io.ErrUnexpectedEOF))
	if _, err := s.Receive(context.Background(), all, half); apperr.From(err).Status != http.StatusBadRequest {
		t.Errorf("half of it: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	slow := io.MultiReader(strings.NewReader(strings.Repeat("a", 5000)), readerFunc(func([]byte) (int, error) { cancel(); return 0, nil }), strings.NewReader("b"))
	if _, err := s.Receive(ctx, all, slow); !errors.Is(err, context.Canceled) {
		t.Errorf("after the end of the request: %v", err)
	}
	if found := left(t, s); len(found) != 0 {
		t.Errorf("left: %q", found)
	}
}

type readerFunc func([]byte) (int, error)

func (f readerFunc) Read(p []byte) (int, error) { return f(p) }

// A few bytes can say that they are a picture of billions of pixels.
func TestHugePicturesAreNotDecoded(t *testing.T) {
	s := New(t.TempDir(), 1<<20)
	head := binary.BigEndian.AppendUint32(binary.BigEndian.AppendUint32(nil, 60000), 60000)
	bomb := "\x89PNG\r\n\x1a\n" + chunk("IHDR", append(head, 8, 6, 0, 0, 0)) + chunk("IDAT", []byte("x"))
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if _, err := s.Receive(ctx, all, strings.NewReader(bomb)); problem(err) != "file-size" {
		t.Errorf("%v", err)
	}
	for _, x := range []struct {
		w, h   int
		simple bool
		fits   bool
	}{
		{4032, 3024, true, true}, {4032, 3024, false, true}, {8160, 6120, true, true}, // what phones take
		{8160, 6120, false, false}, {9000, 7000, true, false}, {65535, 65535, true, false},
	} {
		if got := (looks{Config: image.Config{Width: x.w, Height: x.h}, simple: x.simple}).weight() <= maxPixels; got != x.fits {
			t.Errorf("%d x %d, simple %v: %v", x.w, x.h, x.simple, got)
		}
	}
	if n := (looks{Config: image.Config{Width: 1, Height: 64000}, simple: true}).weight(); n != 32*64000 {
		t.Errorf("a thin one counts for %d", n)
	}
}

// A small file can ask for the whole picture to be gone over thousands of times.
func TestPicturesInTooManySteps(t *testing.T) {
	s, photo := New(t.TempDir(), 1<<20), jpegOf(t, flag())
	scan := photo[strings.Index(photo, "\xff\xda") : len(photo)-2]
	repeated := func(n int) string { return photo[:len(photo)-2] + strings.Repeat(scan, n) + "\xff\xd9" }
	if l, err := lookJPEG(strings.NewReader(repeated(3))); err != nil || l.steps != 4 {
		t.Errorf("%+v %v", l, err)
	}
	if _, err := s.Receive(context.Background(), all, strings.NewReader(repeated(maxSteps))); problem(err) != "file-type" {
		t.Errorf("%v", err)
	}
	// also where the segments cannot be followed: the decoder reads on after them
	if l, _ := lookJPEG(strings.NewReader(photo[:2] + "xx" + repeated(3)[2:])); l.steps != 4 {
		t.Errorf("%+v", l)
	}
}

// Some pictures take several times the memory of others with the same number of pixels.
func TestLooks(t *testing.T) {
	baseline := jpegOf(t, flag(), []byte("Exif\x00\x00"))
	grey := image.NewGray(image.Rect(0, 0, 8, 8))
	deep := image.NewNRGBA64(image.Rect(0, 0, 8, 8))
	interlaced := func() string {
		b := []byte(pngOf(t, grey, ""))
		b[28] = 1
		binary.BigEndian.PutUint32(b[29:], crc32.ChecksumIEEE(b[12:29]))
		return string(b)
	}()
	for what, x := range map[string]struct {
		content string
		look    func(io.ReadSeeker) (looks, error)
		simple  bool
	}{
		"baseline":           {baseline, lookJPEG, true},
		"grey":               {jpegOf(t, grey), lookJPEG, true},
		"progressive":        {strings.Replace(baseline, "\xff\xc0", "\xff\xc2", 1), lookJPEG, false},
		"something between":  {baseline[:2] + "xx" + strings.Replace(baseline[2:], "\xff\xc0", "\xff\xc2", 1), lookJPEG, false},
		"8 bits per colour":  {pngOf(t, flag(), ""), lookPNG, true},
		"16 bits per colour": {pngOf(t, deep, ""), lookPNG, false},
		"interlaced":         {interlaced, lookPNG, false},
	} {
		l, err := x.look(strings.NewReader(x.content))
		if err != nil || l.simple != x.simple || l.Width == 0 {
			t.Errorf("%s: %+v %v", what, l, err)
		}
	}
}

func TestPicturesWaitForEachOther(t *testing.T) {
	s := New(t.TempDir(), 1<<20)
	if err := s.drawing.Acquire(context.Background(), maxPixels); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err := s.Receive(ctx, all, strings.NewReader(jpegOf(t, flag()))); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("one too many: %v", err)
	}
	receive(t, s, "%PDF-1.7 does not have to wait")
	s.drawing.Release(maxPixels)
	receive(t, s, jpegOf(t, flag()))
}

func TestNames(t *testing.T) {
	for _, x := range []struct{ name, kind, want string }{
		{"foto.jpg", "image/jpeg", "foto.jpg"},
		{"Foto.JPEG", "image/jpeg", "Foto.JPEG"},
		{"photo", "image/png", "photo.png"},
		{"IMG_1.heic", "image/jpeg", "IMG_1.heic.jpg"},
		{"invoice.hta", "application/pdf", "invoice.hta.pdf"},
		{"../../etc/passwd", "application/pdf", "passwd.pdf"},
		{`C:\Users\wawan\foto.png`, "image/png", "foto.png"},
		{"a\r\nSet-Cookie: x\x00\u202e.pdf", "application/pdf", "aSet-Cookie x.pdf"},
		{"", "image/png", "file.png"},
		{"..", "text/plain", "file"},
		{"catatan é.txt", "text/plain", "catatan é.txt"},
		{strings.Repeat("ä", 300) + ".pdf", "application/pdf", strings.Repeat("ä", 200) + ".pdf"},
		{"x." + strings.Repeat("y", 300), "text/plain", "x." + strings.Repeat("y", 19)},
	} {
		if got := called(x.name, x.kind); got != x.want {
			t.Errorf("%q: %q, not %q", x.name, got, x.want)
		}
	}
}

func TestServe(t *testing.T) {
	s := New(t.TempDir(), 1<<20)
	stored := func(name, content string) *File {
		c, err := s.Receive(context.Background(), all, strings.NewReader(content))
		if err != nil {
			t.Fatal(err)
		}
		defer c.Close()
		if err := s.place(c); err != nil {
			t.Fatal(err)
		}
		return &File{ID: "1", Name: called(name, c.Type), Type: c.Type, SHA256: c.SHA256}
	}
	get := func(f *File, headers ...string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodGet, "/file/1", nil)
		for i := 0; i < len(headers); i += 2 {
			r.Header.Set(headers[i], headers[i+1])
		}
		w := httptest.NewRecorder()
		if err := s.Serve(w, r, f); err != nil {
			t.Fatal(err)
		}
		return w
	}
	page := stored("café.html", "not known to be a page: <script>alert(1)</script>")
	pdf := stored("surat.pdf", "%PDF-1.7 as it is")
	for _, x := range []struct {
		f           *File
		kind, shown string
	}{
		{stored("foto", jpegOf(t, flag())), "image/jpeg", "inline; filename=foto.jpg"},
		{pdf, "application/pdf", "attachment; filename=surat.pdf"},
		{page, "text/plain", "attachment; filename*=utf-8''caf%C3%A9.html"},
	} {
		h := get(x.f).Header()
		if h.Get("Content-Type") != x.kind || h.Get("Content-Disposition") != x.shown || h.Get("X-Content-Type-Options") != "nosniff" ||
			h.Get("Cache-Control") != "private, no-cache" || !strings.Contains(h.Get("Content-Security-Policy"), "default-src 'none'") || !strings.Contains(h.Get("Content-Security-Policy"), "sandbox") {
			t.Errorf("%s: %v", x.f.Name, h)
		}
	}
	first := get(pdf)
	if again := get(pdf, "If-None-Match", first.Header().Get("ETag")); again.Code != http.StatusNotModified || again.Body.Len() != 0 {
		t.Errorf("a second time: %d", again.Code)
	}
	if other := get(pdf, "If-None-Match", get(page).Header().Get("ETag")); other.Code != http.StatusOK {
		t.Errorf("of another file: %d", other.Code)
	}
	if part := get(pdf, "Range", "bytes=5-7"); part.Code != http.StatusPartialContent || part.Body.String() != "1.7" {
		t.Errorf("a part: %d %s", part.Code, part.Body)
	}
	if err := s.Serve(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil), &File{SHA256: strings.Repeat("0", 64)}); err == nil {
		t.Error("its content is not there")
	}
}
