package emit

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"tmfoda/internal/write"
)

// parkedDir keeps what people wrote in packages that are no longer generated. Go does not look
// into directories that start with an underscore, so it cannot break the build, as hooks.go of a
// resource that is gone would.
const parkedDir = "_parked"

// move is a file of a person that goes somewhere else, both paths relative to the module.
type move struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// packages are the directories of components among generated paths: internal/<id> and those below.
func packages(paths []string) map[string]bool {
	out := map[string]bool{}
	for _, p := range paths {
		dir := path.Dir(p)
		id, _, _ := strings.Cut(strings.TrimPrefix(dir, "internal/"), "/")
		if strings.HasPrefix(dir, "internal/") && id != "app" && id != "platform" {
			out[dir] = true
			out["internal/"+id] = true
		}
	}
	return out
}

// moves finds the files of people in packages that go (park), and in those that come back
// (restore). files is what this run generates.
func moves(root string, m *write.Manifest, files []write.File) (park, restore []move, err error) {
	planned := map[string]bool{}
	var paths []string
	for _, f := range files {
		planned[f.Path] = true
		paths = append(paths, f.Path)
	}
	now, before := packages(paths), packages(keys(m.Files))
	for _, home := range keys(now) {
		before[home] = before[home] || false // ids that are new have something parked, perhaps
	}
	for _, home := range keys(before) {
		id := strings.TrimPrefix(home, "internal/")
		if strings.Contains(id, "/") {
			continue
		}
		mine, err := filesBelow(root, home)
		if err != nil {
			return nil, nil, err
		}
		for _, p := range mine {
			if _, generated := m.Files[p]; generated || planned[p] {
				continue
			}
			// a package a person added belongs to the component, one of a resource to the resource
			owner := home
			if pkg := packageOf(home, p); before[pkg] || now[pkg] {
				owner = pkg
			}
			if before[owner] && !now[owner] {
				park = append(park, move{p, parkedDir + "/" + strings.TrimPrefix(p, "internal/")})
			}
		}
		if !now[home] {
			continue
		}
		parked, err := filesBelow(root, parkedDir+"/"+id)
		if err != nil {
			return nil, nil, err
		}
		for _, p := range parked {
			to := "internal/" + strings.TrimPrefix(p, parkedDir+"/")
			pkg := packageOf(home, to)
			// every resource has a hooks.go: one that is parked is of a resource that is still gone
			gone := !now[pkg] && slices.Contains(parked, parkedDir+"/"+strings.TrimPrefix(pkg, "internal/")+"/hooks.go")
			if _, err := os.Stat(filepath.Join(root, filepath.FromSlash(to))); !gone && errors.Is(err, fs.ErrNotExist) {
				restore = append(restore, move{p, to})
			}
		}
	}
	return park, restore, nil
}

// packageOf is the directory right below home that p is in, or home.
func packageOf(home, p string) string {
	if pkg, _, ok := strings.Cut(strings.TrimPrefix(p, home+"/"), "/"); ok {
		return home + "/" + pkg
	}
	return home
}

// filesBelow are all files below a directory, sorted; none when it is not there.
func filesBelow(root, dir string) ([]string, error) {
	var out []string
	err := filepath.WalkDir(filepath.Join(root, filepath.FromSlash(dir)), func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, err := filepath.Rel(root, p)
		out = append(out, filepath.ToSlash(rel))
		return err
	})
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	slices.Sort(out)
	return out, err
}

// carryOut moves the files, and removes the directories that are empty then.
func carryOut(root string, list []move) error {
	for _, mv := range list {
		from, to := filepath.Join(root, filepath.FromSlash(mv.From)), filepath.Join(root, filepath.FromSlash(mv.To))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return err
		}
		if err := os.Rename(from, to); err != nil {
			return err
		}
	}
	return nil
}

// removeEmpty removes the directories below dir that have nothing in them any more, dir too.
func removeEmpty(root, dir string) {
	abs := filepath.Join(root, filepath.FromSlash(dir))
	entries, err := os.ReadDir(abs)
	if err != nil {
		return
	}
	for _, e := range entries {
		if e.IsDir() {
			removeEmpty(root, dir+"/"+e.Name())
		}
	}
	_ = os.Remove(abs) // fails when something is left, and that is what it is for
}
