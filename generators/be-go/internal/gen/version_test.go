package gen

import "testing"

// The version of a record is the client's, that of a reference in it is the server's.
func TestVersionOfARecord(t *testing.T) {
	root := &Model{Fields: []*Field{{Name: "Version", Column: "version", Wire: "version", Initial: "1.0"}}}
	if f := root.Fields[0]; !f.Patchable() || root.VersionField() != nil {
		t.Error("PATCH has to change the version of a record")
	}
	ref := &Model{Fields: []*Field{{Name: "Version", Column: "version", Wire: "version", IsVersion: true}}}
	if f := ref.Fields[0]; f.Patchable() || ref.VersionField() == nil {
		t.Error("the version of a reference is managed by the server")
	}
}
