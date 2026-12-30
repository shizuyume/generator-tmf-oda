package flow

import (
	"bytes"
	"os"
	"reflect"
	"regexp"
	"slices"
	"testing"
)

// What people can be given is what the routes ask for, and the list that the other generators read.
func TestRightsAreThoseOfTheRoutes(t *testing.T) {
	list, err := os.ReadFile("../../../shared/flow/access.json")
	if err != nil {
		t.Fatal(err)
	}
	lf := func(b []byte) []byte { return bytes.ReplaceAll(b, []byte("\r\n"), []byte("\n")) }
	if !bytes.Equal(lf(list), lf(access)) {
		t.Error("access.json is not generators/shared/flow/access.json: copy it")
	}
	routes, err := os.ReadFile("../../templates/files/platform/flow/api.go.static")
	if err != nil {
		t.Fatal(err)
	}
	var asked, given []string
	for _, m := range regexp.MustCompile(`= +"(flow:\w+:\w+)"`).FindAllSubmatch(routes, -1) {
		asked = append(asked, string(m[1]))
	}
	collections, actions := rightsOf("flow", "id")
	for _, c := range collections {
		for _, a := range c.Actions {
			given = append(given, "flow:"+c.Name+":"+a)
		}
	}
	slices.Sort(asked)
	slices.Sort(given)
	if len(asked) == 0 || !reflect.DeepEqual(asked, given) {
		t.Errorf("the routes ask for %v, people can be given %v", asked, given)
	}
	if collections[1].Title != "Proses" || actions[2].Name != "flow.run.handle" || actions[2].Title != "Tangani proses" {
		t.Errorf("got %+v, %+v", collections, actions)
	}
}
