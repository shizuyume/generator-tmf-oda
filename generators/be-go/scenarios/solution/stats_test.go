//go:build integration

package app

import (
	"encoding/json"
	"fmt"
	"testing"
)

// The numbers for charts count the records of a list, and only those that whoever asks may see there.
func TestStatsAreOfTheList(t *testing.T) {
	inBothShapes(t, nil, func(t *testing.T, h *house) {
		h.visitor().want(401, "GET", peoplesPath+"/inspection/stats", "")
		counted := map[string]string{}
		for _, login := range []string{"ana", "cika", "wawan"} {
			v := h.visitor().signIn(login)
			for _, path := range []string{"/inspection", "/person", "/site"} {
				status, _, header := v.ask("GET", peoplesPath+path+"?limit=1", "")
				got, numbers, _ := v.ask("GET", peoplesPath+path+"/stats", "")
				if status != got {
					t.Errorf("%s: %s answers %d, and its numbers %d", login, path, status, got)
				}
				if status != 200 {
					continue
				}
				if said, want := fmt.Sprint(numbers["count"]), header.Get("X-Total-Count"); said != want {
					t.Errorf("%s: %s has %s, and counts %s", login, path, want, said)
				}
				counted[login+path] = header.Get("X-Total-Count")
			}
		}
		if counted["ana/inspection"] == counted["wawan/inspection"] {
			t.Errorf("the examples show nothing about who sees what: %v", counted)
		}

		v := h.visitor().signIn("ana")
		by := v.want(200, "GET", peoplesPath+"/person/stats?by=status", "")
		if groups, _ := by["groups"].([]any); len(groups) == 0 || groups[0].(map[string]any)["value"] != "active" {
			t.Errorf("got %v", by)
		}
		if some := v.want(200, "GET", peoplesPath+"/person/stats?login=ana", ""); fmt.Sprint(some["count"]) != "1" {
			t.Errorf("got %v", some)
		}
		wrong := v.want(400, "GET", peoplesPath+"/person/stats?by=nothing&colour=red", "")
		if text, _ := json.Marshal(wrong["errors"]); wrong["problem"] != "input" || len(wrong["errors"].([]any)) != 2 {
			t.Errorf("got %v %s", wrong, text)
		}
	})
}
