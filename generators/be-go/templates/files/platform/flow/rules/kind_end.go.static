package rules

// Taking back, and the end.
func init() {
	register("undo", &kind{
		about: About{Icon: "Undo2", Group: "end", Title: words("Batalkan yang sudah dikerjakan", "Take back what was done"), Hint: words("Mengembalikan langkah yang sudah selesai, dari yang terakhir.", "Takes the finished steps back, from the last one."),
			Says: words("Kembalikan semuanya", "Take everything back"), Exits: []AboutExit{{At: "next", Main: true}}},
		alone: true,
		exits: next,
		reads: func(*Step) []read { return nil },
		check: func(*checker, *Step) {},
		enter: func(m *Machine, v *Visit, s *Step) {
			v.State = WaitsFor
			m.leave(Leaving{Undo: true, Next: s.Next, Visit: v.Seq, Why: "step", Title: s.Called()})
		},
		skip: skipToNext,
	})
	register("end", &kind{
		about: About{Icon: "Flag", Group: "end", Title: words("Selesai", "The end"), Hint: words("Proses berakhir di sini.", "The process ends here."),
			Says: words("Selesai", "The end"), Parts: []Part{{At: "as", Kind: "choice", Title: words("Berakhir sebagai", "Ends as"),
				Options: []AboutOption{{Value: "completed", Title: words("Selesai", "Completed")}, {Value: "stopped", Title: words("Berhenti", "Stopped")}}}}},
		alone: true,
		exits: func(*Step) []Exit { return nil },
		reads: func(*Step) []read { return nil },
		check: func(*checker, *Step) {},
		enter: func(m *Machine, v *Visit, s *Step) {
			m.close(v, Done)
			m.end(either(s.As, "completed"), s.Called(), nil, "")
		},
	})
}
