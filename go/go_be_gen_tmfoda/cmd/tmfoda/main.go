// Command tmfoda generates Go (Gin + GORM + PostgreSQL) backends from TM Forum
// Open API specs. See docs/architecture.md.
package main

import (
	"os"

	"tmfoda/internal/cli"
)

func main() {
	os.Exit(cli.Main(os.Args[1:], os.Stdout, os.Stderr))
}
