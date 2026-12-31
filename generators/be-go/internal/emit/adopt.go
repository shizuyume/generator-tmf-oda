package emit

import (
	"bytes"
	"fmt"
	"go/format"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"

	"tmfoda/internal/write"
)

// adopted is what a service that was generated on its own hands over to a solution (01-yaml-aplikasi.md, 3.11): what is
// known of the tables of one of its components, its migrations, and what people wrote in its packages. The service
// itself stays as it is.
type adopted struct {
	entry  write.Component
	module string // its Go module, which imports in the code of people name
	files  map[string][]byte
}

var moduleLine = regexp.MustCompile(`(?m)^module\s+(\S+)`)

// adopt reads the service in dir. The component has the name there that it has in the solution.
func adopt(dir, id string) (*adopted, error) {
	m, err := write.ReadManifest(dir)
	if err != nil {
		return nil, fmt.Errorf("adopt: %w", err)
	}
	entry, ok := m.Components[id]
	switch {
	case m.Solution != "":
		return nil, fmt.Errorf("adopt: %s is a solution, not a service on its own", dir)
	case !ok:
		return nil, fmt.Errorf("adopt: the service in %s has no component %s", dir, id)
	}
	mod, err := os.ReadFile(filepath.Join(dir, "go.mod"))
	if err != nil {
		return nil, fmt.Errorf("adopt: %w", err)
	}
	name := moduleLine.FindSubmatch(mod)
	if name == nil {
		return nil, fmt.Errorf("adopt: %s says no module", filepath.Join(dir, "go.mod"))
	}
	out := &adopted{entry: entry, module: string(name[1]), files: map[string][]byte{}}
	for _, home := range []string{"migrations/" + id, "internal/" + id} {
		paths, err := filesBelow(dir, home)
		if err != nil {
			return nil, err
		}
		for _, p := range paths {
			if _, generated := m.Files[p]; generated {
				continue
			}
			if out.files[p], err = os.ReadFile(filepath.Join(dir, filepath.FromSlash(p))); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

// prior is what is known of a component from before: from the last time, or from the service it comes from.
func (s *solution) prior(in Input) (write.Component, bool, error) {
	id := in.Place.Component
	if c, there := s.known(id); there || in.Adopt == "" {
		return c, there, nil
	}
	old, err := adopt(in.Adopt, id)
	if err != nil {
		return write.Component{}, false, err
	}
	s.adopted[id] = old
	return old.entry, true, nil
}

// takeOver puts the migrations and the code of people of adopted services where they were in those, in place of what a
// new component would begin with. The code of a resource that is not chosen is parked: nothing would compile it.
func (s *solution) takeOver() error {
	at := map[string]int{}
	var paths []string
	for i, f := range s.files {
		at[f.Path] = i
		paths = append(paths, f.Path)
	}
	now := packages(paths)
	for _, id := range keys(s.adopted) {
		old := s.adopted[id]
		for _, p := range keys(old.files) {
			text := old.files[p]
			if strings.HasSuffix(p, ".go") {
				var err error
				if text, err = moved(text, old.module, s.o.Module); err != nil {
					return fmt.Errorf("adopt: %s: %w", p, err)
				}
			}
			home := "internal/" + id
			if pkg := packageOf(home, p); strings.HasPrefix(p, home+"/") && !now[pkg] && path.Base(pkg) != id && old.has(pkg+"/hooks.go") {
				p = parkedDir + "/" + strings.TrimPrefix(p, "internal/")
			}
			f := write.File{Path: p, Content: text, Owner: write.User}
			if i, ok := at[p]; ok {
				s.files[i] = f
			} else {
				s.files = append(s.files, f)
			}
		}
	}
	return nil
}

func (a *adopted) has(p string) bool {
	_, ok := a.files[p]
	return ok
}

// moved is Go code whose imports of one module are of another one now.
func moved(text []byte, from, to string) ([]byte, error) {
	out := bytes.ReplaceAll(text, []byte(`"`+from+`/`), []byte(`"`+to+`/`))
	if bytes.Equal(out, text) {
		return text, nil
	}
	return format.Source(out) // another order of imports, perhaps
}
