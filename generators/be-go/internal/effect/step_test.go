package effect

import (
	"errors"
	"testing"
)

// A step of a domain: what it changed is put back, unless somebody has changed it since. A reference is the same while
// it is to the same record, also when that record has another name by now.
func TestStepsAreTakenBack(t *testing.T) {
	ref := func(id, name string) map[string]any {
		return map[string]any{"id": id, "href": "/x/person/" + id, "name": name, "@referredType": "Person"}
	}
	was := Doc{"id": "ins-1", "href": "/x/inspection/ins-1", "status": "Not Started", "inspector": ref("per-work", "Wawan"), "note": "x"}
	is := Doc{"id": "ins-1", "href": "/x/inspection/ins-1", "status": "Cancelled", "inspector": ref("per-check", "Cika"), "cancelReason": "Ditutup", "note": "x"}
	log := Changes("Inspection", "ins-1", was, is, "note")
	if len(log) != 3 || log[0].At != "cancelReason" || log[0].Was != nil || log[1].At != "inspector" || log[2].At != "status" {
		t.Fatalf("log = %+v", log)
	}
	now := clone(is)
	now["inspector"] = ref("per-check", "Cika Pemeriksa") // renamed since
	back, err := Restore(log, now)
	if err != nil {
		t.Fatal(err)
	}
	if len(back) != 3 || back["status"] != "Not Started" || back["cancelReason"] != nil || !alike(back["inspector"], was["inspector"]) {
		t.Errorf("back = %v", back)
	}
	if _, there := back["cancelReason"]; !there {
		t.Error("what was not there is put back as nothing")
	}

	now["status"] = "In Progress"
	var no *Refusal
	if _, err := Restore(log, now); !errors.As(err, &no) || no.Code != RefuseChanged {
		t.Errorf("changed since: %v", err)
	}
	now = clone(is)
	now["inspector"] = ref("per-other", "Cika")
	if _, err := Restore(log, now); !errors.As(err, &no) {
		t.Error("another record with the same name is another reference")
	}
	if back, err := Restore(nil, now); err != nil || len(back) != 0 {
		t.Errorf("nothing to take back: %v %v", back, err)
	}
}
