package emit

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"strings"
	"testing"

	"tmfoda/internal/profile"
)

// maxComplexity is what SonarQube allows a function by default (rule S3776).
const maxComplexity = 15

// The use cases stay readable however many attributes a definition has: what a template repeats
// for each of them is a call, not a branch.
func TestServicesStaySimple(t *testing.T) {
	reg, _ := profile.Load("")
	for _, c := range []struct{ name, profile string }{{"tmf736", "tmf-openapi"}, {"procurement", "enterprise"}, {"inspection", "enterprise"}} {
		load := doc
		if c.name != "tmf736" {
			load = definition(c.name)
		}
		o := opts(t, t.TempDir())
		o.Profile, _ = reg.Get(c.profile)
		if _, err := Run(o, load(t)); err != nil {
			t.Fatal(err)
		}
		services, err := filepath.Glob(filepath.Join(o.ServiceDir, "internal", "*", "*", "service.go"))
		if err != nil || len(services) == 0 {
			t.Fatalf("%s: no services: %v", c.name, err)
		}
		for _, service := range services {
			dir := filepath.Dir(service)
			steps, _ := filepath.Glob(filepath.Join(dir, "steps.go")) // not every resource has them
			for _, file := range append(steps, service, filepath.Join(dir, "mapper.go")) {
				f, err := parser.ParseFile(token.NewFileSet(), file, nil, 0)
				if err != nil {
					t.Fatal(err)
				}
				for _, decl := range f.Decls {
					fn, ok := decl.(*ast.FuncDecl)
					if !ok || fn.Body == nil || file != service && fn.Name.Name != "Given" && fn.Name.Name != "toModel" {
						continue
					}
					if n := complexity(fn.Body, 0); n > maxComplexity {
						t.Errorf("%s %s/%s: %s has a cognitive complexity of %d, more than %d", c.name, filepath.Base(dir), filepath.Base(file), fn.Name.Name, n, maxComplexity)
					}
				}
			}
		}
	}
}

func TestComplexity(t *testing.T) {
	for src, want := range map[string]int{
		`a()`:          0,
		`if a { b() }`: 1,
		`if a { b() } else if c { d() } else { e() }`: 3,
		`for a { if b && c && d || e { f() } }`:       5, // 1 + 2 + the two kinds of operator
		`f(func() { if a { b() } })`:                  2,
		`switch a { case 1: for range b { } }`:        3,
	} {
		f, err := parser.ParseFile(token.NewFileSet(), "", "package p\nfunc _() {\n"+src+"\n}", 0)
		if err != nil {
			t.Fatal(err)
		}
		if got := complexity(f.Decls[0].(*ast.FuncDecl).Body, 0); got != want {
			t.Errorf("%s = %d, want %d", strings.TrimSpace(src), got, want)
		}
	}
}

// complexity is the cognitive complexity of n: one for each branch, loop and row of like
// operators, and one more for each level a branch or loop is nested.
func complexity(n ast.Node, nesting int) int {
	sum := 0
	ast.Inspect(n, func(n ast.Node) bool {
		switch x := n.(type) {
		case *ast.IfStmt:
			sum += 1 + nesting + branches(x, nesting)
		case *ast.ForStmt, *ast.RangeStmt, *ast.SwitchStmt, *ast.TypeSwitchStmt, *ast.SelectStmt:
			sum += 1 + nesting
			ast.Inspect(x, func(in ast.Node) bool {
				if body, ok := in.(*ast.BlockStmt); ok {
					sum += complexity(body, nesting+1)
					return false
				}
				if e, ok := in.(ast.Expr); ok {
					sum += complexity(e, nesting)
					return false
				}
				return true
			})
		case *ast.FuncLit:
			sum += complexity(x.Body, nesting+1)
		case *ast.BinaryExpr:
			if x.Op != token.LAND && x.Op != token.LOR {
				return true
			}
			sum += operators(x)
		default:
			return true
		}
		return false
	})
	return sum
}

// branches is what is inside of an if and its else parts; the if itself has been counted.
func branches(x *ast.IfStmt, nesting int) int {
	sum := complexity(x.Cond, nesting) + complexity(x.Body, nesting+1)
	if x.Init != nil {
		sum += complexity(x.Init, nesting)
	}
	switch other := x.Else.(type) {
	case *ast.IfStmt:
		sum += 1 + branches(other, nesting)
	case *ast.BlockStmt:
		sum += 1 + complexity(other, nesting+1)
	}
	return sum
}

// operators counts the rows of like logical operators in an expression.
func operators(e ast.Expr) int {
	rows, last := 0, token.ILLEGAL
	var walk func(ast.Expr)
	walk = func(e ast.Expr) {
		switch x := e.(type) {
		case *ast.ParenExpr:
			walk(x.X)
		case *ast.UnaryExpr:
			walk(x.X)
		case *ast.BinaryExpr:
			if x.Op != token.LAND && x.Op != token.LOR {
				return
			}
			walk(x.X)
			if x.Op != last {
				rows, last = rows+1, x.Op
			}
			walk(x.Y)
		}
	}
	walk(e)
	return rows
}
