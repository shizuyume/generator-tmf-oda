# Template tree

Rendered by `internal/render` (text/template; `.go.tmpl` output is passed through
`go/format`). Paths and owners of the output files are decided by `internal/plan`,
not here. Every spec-derived string must go through `quote` or `comment` in a
template, never be pasted raw.

Templates arrive per stage: service/, platform/, component/ and resource/ in Stage 4–5.

## Two kinds of files

- `*.tmpl`: rendered with text/template (data: module, service, component, resource).
- `*.static`: copied verbatim, with the import-path token `example.com/svc` replaced by
  the service module path. Used for platform packages that need no data (their
  test files may contain `{{`, which text/template would misread).
