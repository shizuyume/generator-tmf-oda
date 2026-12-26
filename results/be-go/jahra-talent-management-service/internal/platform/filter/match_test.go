package filter

import (
	"encoding/json"
	"strings"
	"testing"
)

// The filter-smoke.mjs seed (A, B, C), as the events/resources Match sees them.
const seed = `{
 "A": {"id":"a","@type":"PartyRevSharingAlgorithm","name":"Standard 70/30 split","description":"Partner keeps 70 percent",
       "count": 3, "active": true, "validFrom": "2026-09-01T07:00:00+07:00",
       "policy":[{"id":"pol-1","name":"Roaming Settlement"},{"id":"pol-2","name":"Content"}],
       "conditionVariable":[{"value":"500","policyCondition":{"id":"pcond-001","name":"Tier 1"}}]},
 "B": {"id":"b","@type":"PartyRevSharingAlgorithm","name":"Premium split","description":"Gold partners",
       "count": 10, "active": false, "validFrom": "2027-01-01",
       "policy":[{"id":"pol-3","name":"Roaming Settlement"}],
       "conditionVariable":[{"value":"100","policyCondition":{"id":"pcond-002","name":"Tier 2"}}]},
 "C": {"id":"c","@type":"PartyRevSharingAlgorithm","name":"Content 50_50%","description":null,
       "policy":[{"id":"pol-4","name":"Content"}], "tags":["x","y"]}
}`

func docs(t *testing.T) map[string]map[string]any {
	t.Helper()
	var out map[string]map[string]any
	if err := json.Unmarshal([]byte(seed), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestMatchSmokeSemantics(t *testing.T) {
	all := docs(t)
	cases := []struct {
		filter string
		want   string // matching labels, sorted
	}{
		{`$[?(@.name=='Premium split')]`, "B"},
		{`$[?(@.name='Premium split')]`, "B"},
		{`$[?(@.name=~/SPLIT/i)]`, "AB"},
		{`$[?(@.name=~/split/)]`, "AB"},
		{`$[?(@.name=~/SPLIT/)]`, ""},
		{`$[?(@.name=~/_/)]`, "C"},
		{`$[?(@.name=~/%/i)]`, "C"},
		{`$[?(@.name=~/70\/30/)]`, "A"},
		{`$[?(@.description!='Gold partners')]`, "AC"},
		{`$[?(@.description==null)]`, "C"},
		{`$[?(@.description!=null)]`, "AB"},
		{`$[?(@.nope==null)]`, "ABC"},
		{`$[?(!(@.name=='Premium split') && (@.description=~/70/ || @.description==null))]`, "AC"},
		{`$[?(@.@type=='PartyRevSharingAlgorithm')]`, "ABC"},
		{`policy[?(@.name=='Content')]`, "AC"},
		// same element: A has (pol-1 Roaming) + (pol-2 Content)
		{`policy[?(@.name=='Roaming Settlement' && @.id=='pol-2')]`, ""},
		{`policy[?(@.name=='Roaming Settlement' && @.id=='pol-3')]`, "B"},
		{`conditionVariable[?(@.policyCondition.id=='pcond-002' && @.value=='100')]`, "B"},
		{`conditionVariable[?(@.policyCondition.id=='pcond-001' && @.value=='100')]`, ""},
		{`conditionVariable[?(@.value==500)]`, "A"},
		{`conditionVariable[?(@.value>200)]`, "A"},
		{`nope[?(@.a==1)]`, ""},
		// a path through an array outside an array scope: any element (not the same one)
		{`$[?(@.policy.id=='pol-2')]`, "A"},
		{`$[?(@.tags=='y')]`, "C"},
		// type-aware comparisons
		{`$[?(@.count>=3 && @.count<10)]`, "A"},
		{`$[?(@.count=='10')]`, "B"},
		{`$[?(@.count=='ten')]`, ""},
		{`$[?(@.count!='ten')]`, "ABC"}, // C has no count: != holds
		{`$[?(@.active==true)]`, "A"},
		{`$[?(@.active=='false')]`, "B"},
		{`$[?(@.active=='no')]`, ""},
		{`$[?(@.active>false)]`, ""},
		{`$[?(@.active=~/t/)]`, ""},
		{`$[?(@.validFrom=='2026-09-01T00:00:00Z')]`, "A"},
		{`$[?(@.validFrom>'2026-12-31')]`, "B"},
		{`$[?(@.name>'D')]`, "AB"},
		{`$[?(@.policy==1)]`, ""},
		{`$[?(@.id==true)]`, ""},
	}
	for _, c := range cases {
		n, err := Parse(c.filter, Limits{})
		if err != nil {
			t.Fatalf("%s: %v", c.filter, err)
		}
		got := ""
		for _, k := range []string{"A", "B", "C"} {
			if Match(n, all[k]) {
				got += k
			}
		}
		if got != c.want {
			t.Errorf("%s: got %q want %q", c.filter, got, c.want)
		}
	}
}

func TestMatchValueShapes(t *testing.T) {
	doc := map[string]any{
		"i": 5, "i32": int32(5), "i64": int64(5), "f32": float32(5), "num": json.Number("5"), "bad": json.Number("x"),
		"s": "7", "word": "abc", "maps": []map[string]any{{"k": "v"}}, "obj": map[string]any{"k": "v"},
		"one": map[string]any{"name": "solo"},
	}
	cases := []struct {
		filter string
		want   bool
	}{
		{`$[?(@.i==5 && @.i32==5 && @.i64==5 && @.f32==5 && @.num==5)]`, true},
		{`$[?(@.bad==5)]`, false},
		{`$[?(@.s==7 && @.s<10 && @.s>'6')]`, true},
		{`$[?(@.word==7)]`, false},
		{`$[?(@.word!=7)]`, true},
		{`$[?(@.word==true)]`, false},
		{`$[?(@.word<'abd')]`, true},
		{`$[?(@.maps.k=='v')]`, true},
		{`maps[?(@.k=='v')]`, true},
		{`one[?(@.name=='solo')]`, true},
		{`$[?(@.obj=='v')]`, false},
		{`$[?(@.obj!='v')]`, true},
		{`$[?(@.word.deeper==null)]`, true},
		{`$[?(@.word=~/B/i)]`, true},
		{`$[?(@.i <= 5 && @.i >= 5 && !(@.i < 5) && !(@.i > 5))]`, true},
	}
	for _, c := range cases {
		n, err := Parse(c.filter, Limits{})
		if err != nil {
			t.Fatalf("%s: %v", c.filter, err)
		}
		if Match(n, doc) != c.want {
			t.Errorf("%s: want %v", c.filter, c.want)
		}
	}
	if !Match(nil, doc) {
		t.Error("nil node matches everything")
	}
	if !Match(&Cond{Path: []string{"word"}, Op: OpEq, Value: "abc"}, doc) {
		t.Error("a bare expression evaluates on the doc")
	}
	if Match(&Cond{Path: []string{"word"}, Op: Op("~"), Value: "abc"}, doc) {
		t.Error("unknown op")
	}
	if Match(struct{ Node }{}, doc) {
		t.Error("unknown node")
	}
	if !strings.Contains((&Error{Msg: "m"}).Error(), "m") {
		t.Error("error text")
	}
}
