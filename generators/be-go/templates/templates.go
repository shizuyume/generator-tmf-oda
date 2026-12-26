// Package templates embeds the template tree the emitter renders. Layout:
//
//	files/service/    one file per service (main, app wiring, go.mod, Makefile, ...)
//	files/platform/   copied as a tree into internal/platform/
//	files/component/  one file per TMF API (component wiring, OpenAPI, migrations, CTK)
//	files/resource/   one file per resource (model, DTO, mapper, repository, service, handler)
//	files/builtin/    a directory per built-in component of a solution (emit.RegisterBuiltin)
//
// service/solution/ is what a solution gets besides, or instead of, the files of a service on
// its own: each template is at the path of its output.
// Template names in internal/plan are relative to files/.
package templates

import (
	"embed"
	"io/fs"
)

//go:embed all:files
var embedded embed.FS

// FS returns the template tree rooted at files/.
func FS() fs.FS {
	sub, err := fs.Sub(embedded, "files")
	if err != nil {
		panic(err) // files/ is embedded at build time; a failure here is a build bug
	}
	return sub
}
