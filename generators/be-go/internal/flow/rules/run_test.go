package rules

import (
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

type object = map[string]any

var began = time.Date(2026, 12, 26, 3, 0, 0, 0, time.UTC)

func number64(n int64) json.Number { return json.Number(fmt.Sprint(n)) }

// order is what starts the first example flow.
func order(total int64) object {
	return object{"id": "ord-1", "name": "ord-1", "@type": "ProductOrder", "state": "acknowledged",
		"total":            object{"value": number64(total), "unit": "IDR"},
		"customer":         object{"id": "org-7", "name": "PT Maju Jaya", "@referredType": "Organization"},
		"productOrderItem": []any{object{"id": "1", "productOffering": object{"id": "off-1", "name": "Modem"}, "quantity": number64(3)}, object{"id": "2", "productOffering": object{"id": "off-2", "name": "Pasang baru"}, "quantity": number64(1)}},
		"by":               object{"id": "usr-rina", "name": "Rina"}}
}

// driver plays the components, people and the clock for one process.
type driver struct {
	*Machine
	t *testing.T
	// did is what happened outside, in order.
	did []string
	// answers are taken by action or step instead of doing it well.
	answers map[string][]Answer
}

func drive(t *testing.T, name string, start object) *driver {
	t.Helper()
	d := &driver{t: t, answers: map[string][]Answer{}, Machine: &Machine{Doc: parse(t, flows(t)[name]), Cat: catalog(t),
		Run: &Run{ID: "run", Number: 7, StartedAt: began, Start: start}, Now: began, Zone: jakarta}}
	d.Begin()
	return d
}

// calls lets the components answer until nobody is called any more.
func (d *driver) calls() *driver {
	d.t.Helper()
	for range 200 {
		i := slices.IndexFunc(d.Run.Visits, d.Calls)
		if i < 0 {
			return d
		}
		d.call(d.Run.Visits[i])
	}
	d.t.Fatalf("still calling: %v", d.did)
	return d
}

func (d *driver) call(v *Visit) {
	d.t.Helper()
	if v.Due.After(d.Now) {
		d.Now = *v.Due
	}
	in, ok := d.Prepare(v)
	if !ok {
		return
	}
	d.Sent(v, []byte(fmt.Sprint(in)))
	short := v.Call.Action[strings.Index(v.Call.Action, ".")+1:]
	if list := d.answers[v.Call.Action]; len(list) > 0 {
		d.answers[v.Call.Action] = list[1:]
		if list[0].Kind != "" {
			d.did = append(d.did, short+"!"+either(list[0].Code, list[0].Kind))
			d.Answered(v, list[0])
			return
		}
	}
	d.did = append(d.did, short)
	id := fmt.Sprintf("%s-%d", short, v.Seq)
	d.Answered(v, Answer{Kind: AnswerDone, Output: object{"record": object{"id": id, "name": id}, "done": "act-" + id},
		Rows: []any{object{"id": "po-7", "line": []any{object{"sku": "A-1", "quantity": number64(2)}, object{"sku": "B-2", "quantity": number64(1)}, object{"sku": "C-3", "quantity": number64(1)}}}}})
}

func (d *driver) at(step string) *Visit {
	d.t.Helper()
	for _, v := range slices.Backward(d.Run.Visits) {
		if v.Step == step && v.Active() {
			return v
		}
	}
	d.t.Fatalf("the process is not at %s but at %v", step, d.where())
	return nil
}

func (d *driver) where() []string {
	var out []string
	for _, v := range d.Run.active() {
		out = append(out, v.Step+":"+v.State+":"+v.Kind)
	}
	return out
}

func (d *driver) decide(step, outcome string) *driver {
	d.t.Helper()
	d.Decide(d.at(step), outcome, "", Person{ID: "usr-sari", Name: "Sari"}, nil)
	return d.calls()
}

func (d *driver) wants(status string, did ...string) {
	d.t.Helper()
	if d.Run.Status != status || !slices.Equal(d.did, did) {
		d.t.Errorf("%s after %v at %v\nwant %s after %v", d.Run.Status, d.did, d.where(), status, did)
	}
}

func (d *driver) ends(as, title string) {
	d.t.Helper()
	if e := d.Run.Ended; e == nil || e.As != as || e.Title != title {
		d.t.Errorf("ended %+v, want %s %q", e, as, title)
	}
}

func TestSmallOrderNeedsNobody(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(5e6)).calls()
	d.wants(Completed, "productStock.reserve", "productOrder.approve", "customerBill.issue")
	d.ends("completed", "Selesai")
	bill := d.Run.Visits[3]
	want := object{"customer": object{"id": "org-7", "name": "PT Maju Jaya", "@referredType": "Organization"}, "amount": object{"value": json.Number("5000000"), "unit": "IDR"}, "subject": "Pesanan PT Maju Jaya"}
	if !reflect.DeepEqual(bill.Input, want) {
		t.Errorf("the bill was asked for with %v", bill.Input)
	}
	reserve := d.Run.Visits[0].Input
	if got := reserve["items"].([]any)[1]; !reflect.DeepEqual(got, object{"product": object{"id": "off-2", "name": "Pasang baru"}, "quantity": json.Number("1")}) {
		t.Errorf("the second row: %v", got)
	}
	if !reflect.DeepEqual(reserve["for"], object{"id": "ord-1", "name": "ord-1", "@referredType": "ProductOrder"}) {
		t.Errorf("for: %v", reserve["for"])
	}
}

func TestBigOrder(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	d.wants(Waiting, "productStock.reserve")
	if due := d.at("approve").Due; !due.Equal(began.Add(20 * time.Hour)) {
		t.Errorf("reminded at %v", due)
	}
	d.decide("approve", "approved").wants(Completed, "productStock.reserve", "productOrder.approve", "customerBill.issue")

	d = drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	d.decide("approve", "rejected").wants(Completed, "productStock.reserve", "productStock.release", "productOrder.cancel")
	d.ends("stopped", "Pesanan tidak disetujui")
	if in := d.Run.Visits[0].Back.Input; !reflect.DeepEqual(in, object{"record": object{"id": "productStock.reserve-1", "name": "productStock.reserve-1"}}) {
		t.Errorf("released with %v", in)
	}
}

func TestNobodyAnswers(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	d.Now = began.Add(20 * time.Hour)
	d.Wake(d.at("approve"))
	if v := d.at("approve"); v.Wait.Reminded != 1 || !v.Due.Equal(began.Add(24*time.Hour)) {
		t.Errorf("after the reminder: %+v due %v", v.Wait, v.Due)
	}
	d.Now = began.Add(24 * time.Hour)
	d.Wake(d.at("approve"))
	d.calls().wants(Completed, "productStock.reserve", "productStock.release", "productOrder.cancel")
}

func TestNotEnoughStock(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(5e6))
	d.answers["stock.productStock.reserve"] = []Answer{{Kind: AnswerRefused, Code: "not-enough", Message: "Stok tidak cukup"}}
	d.calls().wants(Completed, "productStock.reserve!not-enough", "productOrder.hold")
	d.ends("stopped", "Pesanan ditahan")
	if in := d.Run.Visits[1].Input["reason"]; in != "Stok tidak cukup" {
		t.Errorf("held because %v", in)
	}
}

// The order is cancelled by its owner while the process is anywhere: everything done is taken back once.
func TestStoppedAnywhere(t *testing.T) {
	for calls := range 4 {
		d := drive(t, "pesanan-sampai-tagihan", order(5e6))
		for range calls {
			if i := slices.IndexFunc(d.Run.Visits, d.Calls); i >= 0 {
				d.call(d.Run.Visits[i])
			}
		}
		if d.Run.Ended != nil {
			continue
		}
		rule, clear := d.Stops("order.productOrder.stateChanged", object{"id": "ord-1", "state": "cancelled"})
		if rule == nil || !clear {
			t.Fatal("the rule does not hear the event")
		}
		d.Stop(rule)
		d.calls()
		want := [][]string{nil, {"productStock.reserve", "productStock.release"}, {"productStock.reserve", "productOrder.approve", "productStock.release"}}[calls]
		d.wants(Undone, want...)
		d.ends("undone", "Pesanan dibatalkan")
		if left := d.Run.Ended.Left; calls == 2 && (len(left) != 1 || left[0].Step != "accept-order") {
			t.Errorf("left behind: %v", left)
		}
	}
	d := drive(t, "pesanan-sampai-tagihan", order(5e6))
	for _, event := range []object{{"id": "ord-2", "state": "cancelled"}, {"id": "ord-1", "state": "held"}} {
		if rule, clear := d.Stops("order.productOrder.stateChanged", event); rule != nil || !clear {
			t.Errorf("%v stops the process", event)
		}
	}
}

// A call that was sent is waited for before anything is taken back.
func TestStoppedWhileCalling(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(5e6))
	v := d.at("reserve")
	d.Prepare(v)
	d.Sent(v, []byte("{}"))
	d.Stop(&d.Doc.Stop[0])
	if d.Run.Status != Undoing || !v.Active() {
		t.Fatalf("%s, %v", d.Run.Status, d.where())
	}
	d.Answered(v, Answer{Kind: AnswerDone, Output: object{"record": object{"id": "res-1"}}})
	d.calls().wants(Undone, "productStock.release")

	d = drive(t, "pesanan-sampai-tagihan", order(5e6)) // this time the component was too busy to do it
	v = d.at("reserve")
	d.Prepare(v)
	d.Sent(v, []byte("{}"))
	d.Stop(&d.Doc.Stop[0])
	d.Answered(v, Answer{Kind: AnswerBusy})
	d.wants(Undone)
}

func TestRepeatedUntilThereIsAnAnswer(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(5e6))
	d.answers["stock.productStock.reserve"] = []Answer{{Kind: AnswerAway}, {Kind: AnswerUnsure}, {Kind: AnswerBusy, After: 90 * time.Second}}
	v := d.at("reserve")
	key := d.Run.Key(v)
	d.calls()
	if d.Run.Status != Completed || v.Call.Attempts != 4 || d.Run.Key(v) != key || v.Call.Unsure {
		t.Errorf("%s after %d attempts, unsure %v", d.Run.Status, v.Call.Attempts, v.Call.Unsure)
	}
	if waited := d.Now.Sub(began); waited < 93*time.Second || waited > 100*time.Second {
		t.Errorf("waited %v", waited)
	}
}

func TestGivesUpAfterItsTime(t *testing.T) {
	away := slices.Repeat([]Answer{{Kind: AnswerAway}}, 100)
	d := drive(t, "pesanan-sampai-tagihan", order(5e6))
	d.answers["stock.productStock.reserve"] = away
	d.calls()
	v := d.at("reserve")
	if d.Run.Status != Attention || v.Problem.Code != "no-answer" || v.Problem.Params["component"] != "Stok" || v.Problem.Params["for"] != "1h" || v.Problem.Params["unsure"] != nil {
		t.Fatalf("%s %+v", d.Run.Status, v.Problem)
	}
	if waited := d.Now.Sub(began); waited > time.Hour || waited < 50*time.Minute {
		t.Errorf("gave up after %v", waited)
	}
	key := d.Run.Key(v)
	delete(d.answers, "stock.productStock.reserve")
	d.Retry(v, object{"id": "usr-1"}, false)
	if d.Run.Key(v) != key {
		t.Error("another key, although nobody refused the first")
	}
	if d.calls(); d.Run.Status != Completed {
		t.Errorf("%s at %v", d.Run.Status, d.where())
	}
}

// After a refusal the old key would only get the old answer.
func TestRetryAfterRefusal(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(5e6))
	d.answers["bill.customerBill.issue"] = []Answer{{Kind: AnswerWrong, Code: "input", Message: "Akun penagihan belum ada"}}
	d.calls()
	v := d.at("make-bill")
	if v.Problem.Code != "refused" || v.Problem.Params["message"] != "Akun penagihan belum ada" || !slices.Equal(d.Run.Can(), []string{"retry", "skip", "cancel"}) {
		t.Fatalf("%+v %v", v.Problem, d.Run.Can())
	}
	key := d.Run.Key(v)
	d.Retry(v, nil, false)
	if d.Run.Key(v) == key || v.Call.Request != nil {
		t.Error("the same request again")
	}
	if d.calls(); d.Run.Status != Completed {
		t.Errorf("%s at %v", d.Run.Status, d.where())
	}
}

func TestSkip(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(5e6))
	d.answers["stock.productStock.reserve"] = []Answer{{Kind: AnswerDenied}}
	d.calls()
	if v := d.at("reserve"); v.Problem.Code != "not-allowed" {
		t.Fatalf("%+v", v.Problem)
	}
	if need := d.Doc.Needed("reserve", nil); len(need) != 0 {
		t.Errorf("needs %v", need)
	}
	d.Skip(d.at("reserve"), nil, object{"id": "usr-1"}, "sudah dipesan lewat telepon")
	d.calls().wants(Completed, "productStock.reserve!denied", "productOrder.approve", "customerBill.issue")

	plan := parse(t, flows(t)["periksa-barang"])
	if need := plan.Needed("plan", object{"record": object{}}); !slices.Equal(need, []string{"record.id"}) {
		t.Errorf("needs %v", need)
	}
	// whatever is read of a record, it is the record that has to be chosen
	m := &Machine{Doc: plan, Cat: d.Cat}
	if lacks := m.Lacks("plan", nil); len(lacks) != 1 || lacks[0].Path != "record" || lacks[0].Field == nil || len(lacks[0].Field.To) == 0 {
		t.Errorf("lacks %+v", lacks)
	}
}

func TestCancelledBySomebody(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	d.Cancel(false, object{"id": "usr-1", "name": "Budi"}, "salah input")
	d.wants(Cancelled, "productStock.reserve")
	if d.Run.Ended.Reason != "salah input" || len(d.where()) != 0 {
		t.Errorf("%+v %v", d.Run.Ended, d.where())
	}
	d = drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	d.Cancel(true, object{"id": "usr-1", "name": "Budi"}, "salah input")
	d.calls().wants(Undone, "productStock.reserve", "productStock.release")
}

func TestTakingBackFails(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	d.answers["stock.productStock.release"] = []Answer{{Kind: AnswerRefused, Code: "stock-gone"}}
	d.decide("approve", "rejected")
	u := d.at("reserve")
	if d.Run.Status != Attention || u.Problem.Code != "undo-failed" || !slices.Equal(d.Run.Can(), []string{"retry", "skip"}) {
		t.Fatalf("%s %+v %v", d.Run.Status, u.Problem, d.Run.Can())
	}
	d.Skip(u, nil, object{"id": "usr-1"}, "stoknya dihitung ulang")
	d.calls().wants(Completed, "productStock.reserve", "productStock.release!stock-gone", "productOrder.cancel")
	if b := d.Run.Visits[0].Back; b.State != "failed" {
		t.Errorf("%+v", b)
	}
}

func purchase() object {
	return object{"id": "po-7", "name": "PO-7", "supplier": object{"id": "org-1", "name": "PT Sumber"}, "totalAmount": number64(60e6),
		"line": []any{object{"sku": "A-1", "quantity": number64(2)}}, "by": object{"id": "usr-rina", "name": "Rina"}}
}

func (d *driver) happens(event string, record object) *driver {
	d.t.Helper()
	for _, v := range d.Run.active() {
		if d.Expects(v, event, record) == 1 {
			d.Happened(v, record)
			return d.calls()
		}
	}
	d.t.Fatalf("nobody waits for %s %v at %v", event, record, d.where())
	return d
}

// children ends the flows that steps began.
func (d *driver) children(as string) *driver {
	list := d.Run.Children
	d.Run.Children = nil
	for i, c := range list {
		c.Visit.RunBelow = fmt.Sprintf("child-%d", i)
		d.did = append(d.did, c.Flow+":"+c.Input["sku"].(string))
	}
	for _, c := range list {
		d.ChildEnded(c.Visit, as)
	}
	return d.calls()
}

func TestPartsAndRows(t *testing.T) {
	d := drive(t, "pembelian-barang", purchase())
	d.decide("approve-head", "revise")
	d.happens("procurement.purchaseOrder.changed", object{"id": "po-7"})
	d.decide("approve-head", "approved").decide("approve-director", "approved")
	if got := d.where(); !slices.Equal(got, []string{"prepare:waiting:do", "make-room:waiting:do", "arrive:waiting:do"}) {
		t.Fatalf("at %v", got)
	}
	d.decide("make-room", "ready")
	d.happens("procurement.purchaseOrder.stateChanged", object{"id": "po-7", "status": "received"})
	if n := len(d.Run.Children); n != 2 {
		t.Fatalf("%d checks begun at once, want 2", n)
	}
	d.children("completed").children("completed")
	d.Now = d.Now.Add(3 * 24 * time.Hour)
	d.Wake(d.at("complaints"))
	d.calls().wants(Completed, "purchaseOrder.approve", "purchaseOrder.send", "purchaseOrder.find", "periksa-barang:A-1", "periksa-barang:B-2", "periksa-barang:C-3", "purchaseOrder.close")
}

func TestOneBranchTakesEverythingBack(t *testing.T) {
	d := drive(t, "pembelian-barang", purchase())
	d.decide("approve-head", "approved").decide("approve-director", "approved")
	d.Cancel(true, object{"id": "usr-1"}, "batal")
	u := d.at("send") // no machine can take this back
	if u.Kind != kindUndo || u.Wait.Kind != "person" || len(d.where()) != 1 {
		t.Fatalf("at %v", d.where())
	}
	if _, why := d.May(u, Person{ID: "usr-2", Roles: []string{"pembelian"}}); why != "" {
		t.Errorf("somebody of the role may not: %s", why)
	}
	d.Decide(u, "done", "", Person{ID: "usr-2"}, nil)
	d.wants(Undone, "purchaseOrder.approve", "purchaseOrder.send")
	if left := d.Run.Ended.Left; len(left) != 1 || left[0].Step != "accept" {
		t.Errorf("left behind: %v", left)
	}
}

func TestWhoMayDecide(t *testing.T) {
	d := drive(t, "pembelian-barang", purchase())
	head := Person{ID: "usr-ani", Roles: []string{"kepala-bagian", "direktur"}}
	v := d.at("approve-head")
	for _, c := range []struct {
		who  Person
		why  string
		inst string
	}{
		{head, "", ""},
		{Person{ID: "usr-tono", Roles: []string{"gudang"}}, "not-yours", ""},
		{Person{ID: "usr-rina", Roles: []string{"kepala-bagian"}}, "own-work", ""},
		{Person{ID: "usr-tono", For: []Person{head}}, "", "usr-ani"},
		{Person{ID: "usr-tono", For: []Person{{ID: "usr-rina", Roles: []string{"kepala-bagian"}}}}, "not-yours", ""},
		{Person{ID: "usr-rina", For: []Person{head}}, "own-work", ""},
	} {
		instead, why := d.May(v, c.who)
		got := ""
		if instead != nil {
			got = instead.ID
		}
		if why != c.why || got != c.inst {
			t.Errorf("%+v: %q instead of %q, want %q %q", c.who, why, got, c.why, c.inst)
		}
	}
	d.Decide(v, "approved", "", head, nil)
	if _, why := d.May(d.at("approve-director"), head); why != "own-work" {
		t.Errorf("the head of the department approves twice: %q", why)
	}
	if _, why := d.May(v, head); why != "closed" {
		t.Errorf("a decided task: %q", why)
	}
}

func TestForesee(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	before, _ := json.Marshal(d.Run)
	v := d.at("approve")
	back := []Then{{Kind: "undo", Title: "Lepas stok"}, {Kind: "do", Title: "Batalkan pesanan"}, {Kind: "end", Title: "Pesanan tidak disetujui", As: "stopped"}}
	for answer, want := range map[string][]Then{
		"approved": {{Kind: "do", Title: "Terima pesanan"}, {Kind: "do", Title: "Terbitkan tagihan"}, {Kind: "end", Title: "Selesai", As: "completed"}},
		"rejected": back,
		"":         back,
	} {
		if got := d.Machine.Foresee(v, answer); !reflect.DeepEqual(got, want) {
			t.Errorf("%q: %+v", answer, got)
		}
	}
	if after, _ := json.Marshal(d.Run); string(after) != string(before) {
		t.Error("looking ahead changed the process")
	}

	d = drive(t, "pembelian-barang", purchase())
	if got := d.Machine.Foresee(d.at("approve-head"), "approved"); !reflect.DeepEqual(got, []Then{{Kind: "wait", Title: "Persetujuan direktur"}}) {
		t.Errorf("%+v", got)
	}
	d.decide("approve-head", "approved")
	if got := d.Machine.Foresee(d.at("approve-director"), "approved"); !reflect.DeepEqual(got, []Then{{Kind: "do", Title: "Setujui pembelian"}, {Kind: "do", Title: "Siapkan penerimaan"}}) {
		t.Errorf("%+v", got)
	}
	d.decide("approve-director", "approved")
	if got := d.Machine.Foresee(d.at("make-room"), "ready"); !reflect.DeepEqual(got, []Then{{Kind: "wait", Title: "Siapkan penerimaan"}}) {
		t.Errorf("%+v", got)
	}
}

func TestFactsForWhoDecides(t *testing.T) {
	d := drive(t, "pesanan-sampai-tagihan", order(12.5e6)).calls()
	got, _ := json.Marshal(d.Facts(d.at("approve"), "id"))
	want := `[{"title":"Pelanggan","type":"reference","value":{"id":"org-7","name":"PT Maju Jaya","resource":null}},` +
		`{"title":"Nilai pesanan","type":"money","value":{"unit":"IDR","value":12500000}},` +
		`{"more":0,"title":"Barang","type":"list","value":[` +
		`[{"title":"Barang","type":"reference","value":{"id":"off-1","name":"Modem","resource":null}},{"title":"Jumlah","type":"integer","value":3}],` +
		`[{"title":"Barang","type":"reference","value":{"id":"off-2","name":"Pasang baru","resource":null}},{"title":"Jumlah","type":"integer","value":1}]]}]`
	if string(got) != want {
		t.Errorf("%s", got)
	}
}

func TestTry(t *testing.T) {
	try := func(total int64, answers map[string]TryAnswer) (out []string, trial Trial) {
		trial = Try(parse(t, flows(t)["pesanan-sampai-tagihan"]), catalog(t), order(total), answers, began, jakarta, "id")
		for _, s := range trial.Steps {
			out = append(out, fmt.Sprintf("%v %v %v → %v", s["step"], s["result"], s["after"], s["next"]))
		}
		return out, trial
	}
	got, trial := try(5e6, map[string]TryAnswer{"reserve": {Refused: "not-enough"}})
	if want := []string{"reserve refused PT0S → hold-order", "hold-order done PT0S → held"}; !slices.Equal(got, want) || trial.End["as"] != "stopped" || trial.End["step"] != "held" {
		t.Errorf("%q %v", got, trial.End)
	}
	got, trial = try(12.5e6, map[string]TryAnswer{"approve": {Overdue: true}})
	if want := []string{"reserve done PT0S → big-order", "big-order done PT0S → approve", "approve overdue P1D → put-back", "reserve done P1D → <nil>", "put-back done P1D → cancel-order", "cancel-order done P1D → refused"}; !slices.Equal(got, want) || trial.End["step"] != "refused" {
		t.Errorf("%q", got)
	}
	chose, _ := json.Marshal(trial.Steps[1]["chose"])
	if want := `{"because":[{"holds":true,"is":"atLeast","than":{"unit":"IDR","value":10000000},"title":"Nilai pesanan","type":"money","value":{"unit":"IDR","value":12500000}}],"branch":0,"title":"Di atas 10 juta"}`; string(chose) != want {
		t.Errorf("%s", chose)
	}
	_, trial = try(12.5e6, nil)
	if trial.End["as"] != "completed" || len(trial.Problems) != 0 {
		t.Errorf("%v %v", trial.End, trial.Problems)
	}
	if outcome := fmt.Sprint(trial.Steps[2]["outcome"], trial.Steps[2]["row"]); outcome != "map[id:approved title:Setujui] <nil>" {
		t.Errorf("%s", outcome)
	}
	purchase := Try(parse(t, flows(t)["pembelian-barang"]), catalog(t), purchase(), map[string]TryAnswer{"latest": {Rows: []any{object{"id": "po-7", "line": []any{object{"sku": "A"}}}}}}, began, jakarta, "id")
	if purchase.End["as"] != "completed" || !slices.ContainsFunc(purchase.Steps, func(s map[string]any) bool { return s["step"] == "check-line" && s["row"] == 1 }) {
		t.Errorf("%v %+v", purchase.End, purchase.Problems)
	}
	if _, trial = try(5e6, map[string]TryAnswer{"make-bill": {Failed: true}}); trial.End != nil || len(trial.Problems) != 1 || trial.Problems[0].Code != "no-answer" || trial.Steps[3]["after"] != "PT1H" {
		t.Errorf("nobody answers: %v %v %v", trial.End, trial.Problems, trial.Steps[3])
	}
	alone := clone(flows(t)["pesanan-sampai-tagihan"]).(map[string]any)
	delete(alone["defaults"].(map[string]any), "refused")
	delete(step(alone, "reserve"), "refused")
	if undone := Try(parse(t, alone), catalog(t), order(5e6), map[string]TryAnswer{"reserve": {Refused: "no-stock"}}, began, jakarta, "id"); undone.End["as"] != Undone || undone.End["step"] != nil {
		t.Errorf("everything is taken back, and there is no step it ends at: %v", undone.End)
	}
}
