package cli

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"

	"tmfoda/internal/config"
	"tmfoda/internal/describe"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/names"
	"tmfoda/internal/write"
)

// described makes the list of what each component can do (package describe), in the words people
// have written for its API (names in the configuration). warnings says afterwards what has no name
// and is called as the spec calls it. unnamed stops generate before anything is written when a name
// nobody can be kept from seeing is missing (02-daftar-kemampuan.md 3.7), with all of them at once. A
// domain names things in its definition, which the list does not read yet: nothing is asked of it.
func (m *solutionModel) described(cfg config.Config) (list func(*ir.Document, *gen.Component) ([]byte, error), warnings func() []string,
	unnamed func(string, *write.Manifest, *write.Manifest, map[string]json.RawMessage) error) {
	titles := map[string]string{}
	for _, c := range m.Components {
		titles[c.ID] = c.Title
	}
	var madeUp, needed []string
	list = func(doc *ir.Document, c *gen.Component) ([]byte, error) {
		if doc.IR.Meta.Dialect == ir.DialectDomain {
			data, _, err := describe.List(describe.Component{Doc: doc, Model: c, Title: titles[c.Package]})
			return data, err
		}
		api := "tmf" + strings.ToLower(c.TMF)
		file := "a folder of names (names in " + config.FileName + ")"
		var n *names.Names
		if cfg.Names != "" {
			var err error
			if n, err = names.Load(cfg.Path(cfg.Names), api); err != nil {
				return nil, err
			}
			file = filepath.ToSlash(filepath.Join(cfg.Names, api+".yaml"))
		}
		data, without, err := describe.List(describe.Component{Doc: doc, Model: c, Names: n, Title: titles[c.Package]})
		var must, may []string
		for _, u := range without {
			if u.Needed {
				must = append(must, u.String())
			} else {
				may = append(may, u.String())
			}
		}
		if len(must) > 0 {
			needed = append(needed, fmt.Sprintf("  %s, in %s: %s", c.Package, file, strings.Join(must, ", ")))
		}
		if len(may) > 0 {
			madeUp = append(madeUp, fmt.Sprintf("%s: nobody has written what people call %s; add it to %s", c.Package, shortened(may), file))
		}
		return data, err
	}
	unnamed = func(string, *write.Manifest, *write.Manifest, map[string]json.RawMessage) error {
		if len(needed) == 0 {
			return nil
		}
		return fail(ExitPlanError, "nobody has written what people call these, and nobody can be kept from seeing them:\n%s\n"+
			"tmfoda capabilities names <spec> prints what a file lacks, ready to be filled in", strings.Join(needed, "\n"))
	}
	return list, func() []string { return madeUp }, unnamed
}

// shortened lists a few of many.
func shortened(all []string) string {
	const few = 8
	if len(all) <= few {
		return strings.Join(all, ", ")
	}
	return fmt.Sprintf("%s and %d more", strings.Join(all[:few], ", "), len(all)-few)
}
