package cli

import (
	"fmt"
	"path/filepath"
	"strings"

	"tmfoda/internal/config"
	"tmfoda/internal/describe"
	"tmfoda/internal/gen"
	"tmfoda/internal/ir"
	"tmfoda/internal/names"
)

// described makes the list of what each component can do (package describe), in the words people
// have written for its API (names in the configuration). warnings says afterwards what has no
// name: that is called as the spec calls it, because it cannot be left out.
func (m *solutionModel) described(cfg config.Config) (list func(*ir.Document, *gen.Component) ([]byte, error), warnings func() []string) {
	titles := map[string]string{}
	for _, c := range m.Components {
		titles[c.ID] = c.Title
	}
	var missing []string
	list = func(doc *ir.Document, c *gen.Component) ([]byte, error) {
		api := "tmf" + strings.ToLower(c.TMF)
		var n *names.Names
		if doc.IR.Meta.Dialect != ir.DialectDomain && cfg.Names != "" {
			var err error
			if n, err = names.Load(cfg.Path(cfg.Names), api); err != nil {
				return nil, err
			}
		}
		data, without, err := describe.List(describe.Component{Doc: doc, Model: c, Names: n, Title: titles[c.Package]})
		if len(without) > 0 && doc.IR.Meta.Dialect != ir.DialectDomain {
			missing = append(missing, fmt.Sprintf("%s: nobody has written what people call %s; add it to %s", c.Package, shortened(without), filepath.ToSlash(filepath.Join(cfg.Names, api+".yaml"))))
		}
		return data, err
	}
	return list, func() []string { return missing }
}

// shortened lists a few of many.
func shortened(all []string) string {
	const few = 8
	if len(all) <= few {
		return strings.Join(all, ", ")
	}
	return fmt.Sprintf("%s and %d more", strings.Join(all[:few], ", "), len(all)-few)
}
