package files

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"math"
	"net/http"
	"os"

	"example.com/tmf/jahra-talent-management-service/internal/platform/apperr"
)

// pictures are the types that are drawn anew. That leaves nothing in them but what can
// be seen: not where and when they were taken, and nothing somebody has hidden in them.
var pictures = map[string]struct {
	look   func(io.ReadSeeker) (looks, error)
	decode func(io.Reader) (image.Image, error)
	encode func(io.Writer, image.Image) error
}{
	"image/jpeg": {lookJPEG, jpeg.Decode, func(w io.Writer, m image.Image) error { return jpeg.Encode(w, m, &jpeg.Options{Quality: 90}) }},
	"image/png":  {lookPNG, png.Decode, png.Encode},
}

// looks is what a picture says about itself before it is decoded.
type looks struct {
	image.Config
	way    int  // which way up it is: 1 to 8, as EXIF counts
	simple bool // decoding it takes no more memory than usual
	steps  int  // how often the whole picture is gone over until it is there
}

// maxSteps is more than any camera or program needs (about ten), and few enough that a small
// file cannot keep the service busy for minutes.
const maxSteps = 100

// maxPixels is the size of the largest picture, and of all together that are drawn at the
// same moment. That takes about 200 MB.
const maxPixels = 8192 * 6144

// weight is how many pixels a picture counts for: decoders work on whole blocks, and take
// up to four times the memory for one that is not simple.
func (l looks) weight() int64 {
	blocks := func(n int) int64 { return (int64(n) + 31) / 32 * 32 }
	n := blocks(l.Width) * blocks(l.Height)
	if !l.simple {
		n *= 4
	}
	return n
}

// redraw makes a new picture of the one somebody has sent, and turns it upright.
func (s *Store) redraw(ctx context.Context, sent *Content) (*Content, error) {
	f, err := os.Open(sent.temp)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	kind, unreadable := pictures[sent.Type], apperr.Refuse(http.StatusBadRequest, "file-type", "The picture cannot be read")
	l, err := kind.look(f)
	if err != nil || l.steps > maxSteps {
		return nil, unreadable
	}
	if l.weight() > maxPixels {
		return nil, apperr.Refuse(http.StatusRequestEntityTooLarge, "file-size", "The picture has too many pixels")
	}
	if err := s.drawing.Acquire(ctx, l.weight()); err != nil {
		return nil, err
	}
	defer s.drawing.Release(l.weight())
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	m, err := kind.decode(&source{ctx: ctx, r: f, limit: math.MaxInt64})
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err != nil {
		return nil, unreadable
	}
	if l.way > 1 {
		m = upright{m, l.way}
	}
	return s.write(sent.Type, func(w io.Writer) error { return kind.encode(w, m) })
}

func lookJPEG(r io.ReadSeeker) (looks, error) {
	size, err := jpeg.DecodeConfig(r)
	if err != nil {
		return looks{}, err
	}
	l := looks{Config: size, way: 1}
	usual := size.ColorModel == color.YCbCrModel || size.ColorModel == color.GrayModel
	if l.steps, err = scans(r); err != nil {
		return l, err
	}
	if _, err := r.Seek(2, io.SeekStart); err != nil {
		return l, err
	}
	// The segments before the picture itself. Where they cannot be followed, it counts as
	// not simple.
	for b := bufio.NewReader(r); ; {
		mark, err := b.ReadByte()
		if err != nil || mark != 0xff {
			return l, nil
		}
		for mark == 0xff {
			if mark, err = b.ReadByte(); err != nil {
				return l, nil
			}
		}
		var n [2]byte
		if _, err := io.ReadFull(b, n[:]); err != nil || mark < 0xc0 || mark == 0xd9 || mark == 0xda {
			return l, nil
		}
		data := make([]byte, max(int(binary.BigEndian.Uint16(n[:])), 2)-2)
		if _, err := io.ReadFull(b, data); err != nil {
			return l, nil
		}
		switch mark {
		case 0xc0, 0xc1: // 0xc2 is a progressive one
			l.simple = usual
		case 0xe1:
			if exif, ok := bytes.CutPrefix(data, []byte("Exif\x00\x00")); ok {
				l.way = orientation(exif)
			}
		}
	}
}

// scans counts how often FF DA is in a JPEG, wherever that is: each scan begins with it, and
// inside of one it does not occur.
func scans(r io.ReadSeeker) (n int, err error) {
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return 0, err
	}
	last := byte(0)
	for b := bufio.NewReader(r); ; {
		c, err := b.ReadByte()
		if err == io.EOF {
			return n, nil
		}
		if err != nil {
			return n, err
		}
		if last == 0xff && c == 0xda {
			n++
		}
		last = c
	}
}

func lookPNG(r io.ReadSeeker) (looks, error) {
	size, err := png.DecodeConfig(r)
	if err != nil {
		return looks{}, err
	}
	l := looks{Config: size, way: 1}
	if _, err := r.Seek(8, io.SeekStart); err != nil {
		return l, err
	}
	for b := bufio.NewReader(r); ; {
		var head [8]byte // length and name of a chunk
		if _, err := io.ReadFull(b, head[:]); err != nil {
			return l, nil
		}
		n, name := int(binary.BigEndian.Uint32(head[:])), string(head[4:])
		if (name == "IHDR" || name == "eXIf") && n < 1<<16 {
			data := make([]byte, n)
			if _, err := io.ReadFull(b, data); err != nil {
				return l, nil
			}
			if name == "eXIf" {
				l.way = orientation(data)
			} else {
				l.simple = n == 13 && data[8] <= 8 && data[12] == 0 // bits per colour, interlaced
			}
			n = 0
		}
		if _, err := b.Discard(n + 4); err != nil { // the rest, and a checksum
			return l, nil
		}
	}
}

// orientation is which way up a picture is, as the camera wrote it down (EXIF); 1 is upright.
func orientation(exif []byte) int {
	var order binary.ByteOrder
	switch {
	case len(exif) < 8:
		return 1
	case bytes.HasPrefix(exif, []byte("II*\x00")):
		order = binary.LittleEndian
	case bytes.HasPrefix(exif, []byte("MM\x00*")):
		order = binary.BigEndian
	default:
		return 1
	}
	at := int64(order.Uint32(exif[4:]))
	if at+2 > int64(len(exif)) {
		return 1
	}
	entries := exif[at+2:]
	for n := order.Uint16(exif[at:]); n > 0 && len(entries) >= 12; n-- {
		if order.Uint16(entries) == 0x0112 {
			if way := order.Uint16(entries[8:]); way >= 1 && way <= 8 {
				return int(way)
			}
			return 1
		}
		entries = entries[12:]
	}
	return 1
}

// upright shows a picture that is on its side, upside down or mirrored as it should be seen.
type upright struct {
	image.Image
	way int
}

func (u upright) Bounds() image.Rectangle {
	b := u.Image.Bounds()
	if u.way >= 5 {
		return image.Rect(0, 0, b.Dy(), b.Dx())
	}
	return b
}

func (u upright) At(x, y int) color.Color {
	last := u.Image.Bounds().Max.Sub(image.Pt(1, 1))
	switch u.way {
	case 2:
		x = last.X - x
	case 3:
		x, y = last.X-x, last.Y-y
	case 4:
		y = last.Y - y
	case 5:
		x, y = y, x
	case 6:
		x, y = y, last.Y-x
	case 7:
		x, y = last.X-y, last.Y-x
	case 8:
		x, y = last.X-y, x
	}
	return u.Image.At(x, y)
}
