package render

import (
	"bytes"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"path"
	"strconv"
	"strings"
)

// PruneImports removes imports a rendered file does not use, so templates may
// import every package a variant could need. Blank and dot imports are kept. A
// package's name is its alias, else the last path element (skipping a /vN major
// suffix); templates alias any import whose name differs from that.
func PruneImports(src []byte) ([]byte, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "", src, parser.ParseComments)
	if err != nil {
		return nil, err
	}
	used := map[string]bool{}
	ast.Inspect(f, func(n ast.Node) bool {
		if sel, ok := n.(*ast.SelectorExpr); ok {
			if id, ok := sel.X.(*ast.Ident); ok && id.Obj == nil {
				used[id.Name] = true
			}
		}
		return true
	})
	changed := false
	for _, decl := range f.Decls {
		gd, ok := decl.(*ast.GenDecl)
		if !ok || gd.Tok != token.IMPORT {
			continue
		}
		kept := gd.Specs[:0]
		for _, spec := range gd.Specs {
			is := spec.(*ast.ImportSpec)
			if keepImport(is, used) {
				kept = append(kept, spec)
			} else {
				changed = true
			}
		}
		gd.Specs = kept
	}
	if !changed {
		return src, nil
	}
	// Drop import declarations that became empty.
	decls := f.Decls[:0]
	for _, decl := range f.Decls {
		if gd, ok := decl.(*ast.GenDecl); ok && gd.Tok == token.IMPORT && len(gd.Specs) == 0 {
			continue
		}
		decls = append(decls, decl)
	}
	f.Decls = decls
	f.Imports = nil
	var buf bytes.Buffer
	if err := format.Node(&buf, fset, f); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func keepImport(is *ast.ImportSpec, used map[string]bool) bool {
	p, _ := strconv.Unquote(is.Path.Value)
	if is.Name != nil {
		if is.Name.Name == "_" || is.Name.Name == "." {
			return true
		}
		return used[is.Name.Name]
	}
	return used[importName(p)]
}

func importName(p string) string {
	base := path.Base(p)
	if len(base) > 1 && base[0] == 'v' && strings.Trim(base[1:], "0123456789") == "" {
		base = path.Base(path.Dir(p))
	}
	return base
}
