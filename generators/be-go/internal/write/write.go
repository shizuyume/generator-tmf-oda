// Package write puts generated files on disk with an ownership model:
//
//   - Generated files are rewritten on every run. A generated file whose content
//     no longer matches the hash in the manifest was edited by hand; it is reported
//     as a conflict and left alone unless Force is set.
//   - User files (hooks, local seeds, extra routes) are written once and never
//     touched again, the same rule tmfgen applies to *.hooks.ts and
//     *.seed.local.ts.
//
// The manifest (.tmfoda-manifest.json) records generated-file hashes and the
// components a service holds, so several TMF APIs can share one service.
package write

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

// ManifestName is the manifest file at the service root.
const ManifestName = ".tmfoda-manifest.json"

// Owner says who owns a file after the first write.
type Owner int

const (
	Generated Owner = iota // rewritten by every run
	User                   // written once, then owned by the developer
)

func (o Owner) String() string {
	if o == User {
		return "user"
	}
	return "generated"
}

// File is one output file. Path is slash-separated and relative to the root.
type File struct {
	Path    string
	Content []byte
	Owner   Owner
}

// Manifest is the persisted state of a service.
type Manifest struct {
	GeneratorVersion string               `json:"generatorVersion"`
	Profile          string               `json:"profile"`
	Components       map[string]Component `json:"components"`
	Files            map[string]string    `json:"files"` // path → sha256 of generated content

	// Solution is the name of the solution this is; the rest is only there with it.
	Solution string `json:"solution,omitempty"`
	// Parked are components that were taken out. Their tables are still in the database, so what is
	// known of them comes back with them.
	Parked map[string]Component `json:"parked,omitempty"`
	// Numbered are files whose content gets a new number whenever it changes: flows, by their path.
	Numbered map[string]Numbered `json:"numbered,omitempty"`
}

// Numbered is the number of a content, and what it was.
type Numbered struct {
	Number int    `json:"number"`
	SHA256 string `json:"sha256"`
}

// Number gives the content of a file its number: the one it has, or the next when it changed.
func (m *Manifest) Number(path string, content []byte) int {
	if m.Numbered == nil {
		m.Numbered = map[string]Numbered{}
	}
	n := m.Numbered[path]
	if sum := hash(content); n.SHA256 != sum {
		n = Numbered{Number: n.Number + 1, SHA256: sum}
		m.Numbered[path] = n
	}
	return n.Number
}

// Clone is a copy that can be tried out: Apply changes a manifest even when it writes nothing.
func (m *Manifest) Clone() (*Manifest, error) {
	data, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	var out Manifest
	return &out, json.Unmarshal(data, &out)
}

// Component records one TMF API emitted into the service.
type Component struct {
	TMFNumber   string   `json:"tmfNumber"`
	SpecTitle   string   `json:"specTitle"`
	SpecVersion string   `json:"specVersion"`
	BasePath    string   `json:"basePath"`
	Package     string   `json:"package"`
	Exchange    string   `json:"exchange"`
	Resources   []string `json:"resources"`
	// Definition is true for an API made from a domain definition: it has no OpenAPI
	// contract, and what it is made from is nobody else's business.
	Definition bool `json:"definition,omitempty"`
	// Schema is the table → column → SQL definition snapshot of the last emit;
	// the next emit diffs against it to write a new migration.
	Schema map[string]map[string]string `json:"schema"`
	// Unique is table → columns no two live rows may share, as of the last emit.
	Unique map[string][]string `json:"unique,omitempty"`
	// LookUps is the same for the columns that rows are looked up by.
	LookUps map[string][]string `json:"lookUps,omitempty"`
	// Migrations is the number of the last migration written for the component.
	Migrations int `json:"migrations"`
	// Parts is what the API has beyond data (internal/gen, Part…): sign-in, files, …
	Parts []string `json:"parts,omitempty"`

	// Of a component of a solution only.

	// Title is what people call it.
	Title string `json:"title,omitempty"`
	// Profile is the profile it was generated with; a service on its own has one for all its APIs.
	Profile string `json:"profile,omitempty"`
	// Builtin is what builtin: named: its code comes with the generator.
	Builtin string `json:"builtin,omitempty"`
	// External are relations to resources that were not chosen, resource.attribute: they stay
	// references, even when the resource is chosen later.
	External []string `json:"external,omitempty"`
	// Relations is table.column → the table its foreign key points to.
	Relations map[string]string `json:"relations,omitempty"`
	// Kept are tables of resources that are no longer generated. They are still in the database.
	Kept map[string]map[string]string `json:"kept,omitempty"`
}

// Has reports whether the API has a part.
func (c Component) Has(part string) bool { return slices.Contains(c.Parts, part) }

// Tables are the names of its tables, sorted.
func (c Component) Tables() []string { return slices.Sorted(maps.Keys(c.Schema)) }

// Result lists what a run did, each list sorted.
type Result struct {
	Written   []string // created or changed
	Unchanged []string // identical content already on disk
	Kept      []string // user files that already existed
	Conflicts []string // generated files edited by hand (not overwritten)
	Removed   []string // generated files from a previous run that are no longer produced
}

// Writer applies files under Root.
type Writer struct {
	Root   string
	DryRun bool
	Force  bool
}

// ReadManifest loads the manifest under root; a missing one is empty.
func ReadManifest(root string) (*Manifest, error) {
	m := &Manifest{Components: map[string]Component{}, Files: map[string]string{}}
	data, err := os.ReadFile(filepath.Join(root, ManifestName))
	if errors.Is(err, os.ErrNotExist) {
		return m, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(data, m); err != nil {
		return nil, fmt.Errorf("%s: %w", ManifestName, err)
	}
	if m.Components == nil {
		m.Components = map[string]Component{}
	}
	if m.Files == nil {
		m.Files = map[string]string{}
	}
	return m, nil
}

// Apply writes files and updates m in place. prune lists path prefixes this run is
// responsible for: generated files under a prefix that are in the manifest but not
// in files are deleted (when unmodified), so a resource dropped from the spec does
// not leave dead code behind. Pass nil to never delete.
func (w Writer) Apply(m *Manifest, files []File, prune []string) (Result, error) {
	var res Result
	seen := map[string]bool{}
	for _, f := range files {
		if err := checkPath(f.Path); err != nil {
			return res, err
		}
		if seen[f.Path] {
			return res, fmt.Errorf("file %s produced twice", f.Path)
		}
		seen[f.Path] = true
	}

	for _, f := range files {
		abs := filepath.Join(w.Root, filepath.FromSlash(f.Path))
		disk, err := os.ReadFile(abs)
		exists := err == nil
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return res, err
		}

		if f.Owner == User {
			if exists {
				res.Kept = append(res.Kept, f.Path)
				continue
			}
			if err := w.write(abs, f.Content); err != nil {
				return res, err
			}
			res.Written = append(res.Written, f.Path)
			continue
		}

		newHash := hash(f.Content)
		if exists {
			diskHash := hash(disk)
			if diskHash == newHash {
				m.Files[f.Path] = newHash
				res.Unchanged = append(res.Unchanged, f.Path)
				continue
			}
			recorded, known := m.Files[f.Path]
			if (!known || recorded != diskHash) && !w.Force {
				res.Conflicts = append(res.Conflicts, f.Path)
				continue
			}
		}
		if err := w.write(abs, f.Content); err != nil {
			return res, err
		}
		m.Files[f.Path] = newHash
		res.Written = append(res.Written, f.Path)
	}

	for p, recorded := range m.Files {
		if seen[p] || !underAny(p, prune) {
			continue
		}
		abs := filepath.Join(w.Root, filepath.FromSlash(p))
		disk, err := os.ReadFile(abs)
		if errors.Is(err, os.ErrNotExist) {
			delete(m.Files, p)
			continue
		}
		if err != nil {
			return res, err
		}
		if hash(disk) != recorded && !w.Force {
			res.Conflicts = append(res.Conflicts, p)
			continue
		}
		if !w.DryRun {
			if err := os.Remove(abs); err != nil {
				return res, err
			}
		}
		delete(m.Files, p)
		res.Removed = append(res.Removed, p)
	}

	for _, s := range [][]string{res.Written, res.Unchanged, res.Kept, res.Conflicts, res.Removed} {
		slices.Sort(s)
	}
	return res, nil
}

// SaveManifest writes m (keys sorted by encoding/json, so the file is stable).
func (w Writer) SaveManifest(m *Manifest) error {
	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	return w.write(filepath.Join(w.Root, ManifestName), append(data, '\n'))
}

func (w Writer) write(abs string, content []byte) error {
	if w.DryRun {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	// Write to a temp file and rename, so an interrupted run never leaves a
	// half-written source file behind.
	tmp, err := os.CreateTemp(filepath.Dir(abs), ".tmfoda-*")
	if err != nil {
		return err
	}
	if _, err := tmp.Write(content); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return os.Rename(tmp.Name(), abs)
}

func checkPath(p string) error {
	if p == "" || strings.Contains(p, `\`) || path.IsAbs(p) || filepath.IsAbs(p) || path.Clean(p) != p || strings.HasPrefix(p, "../") || p == ".." {
		return fmt.Errorf("invalid output path %q (want a clean relative slash path)", p)
	}
	return nil
}

func underAny(p string, prefixes []string) bool {
	for _, pre := range prefixes {
		if p == pre || strings.HasPrefix(p, strings.TrimSuffix(pre, "/")+"/") {
			return true
		}
	}
	return false
}

func hash(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
