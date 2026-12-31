package ir

import "encoding/json"

// App is what a domain definition says beyond its data: who may sign in and do
// what, the steps a record goes through, and screens that are made from records.
// The blocks are described in docs/app-contract.md, 1. nil for a TMF spec.
type App struct {
	Language  string
	TimeZone  string
	Access    *Access
	Audit     *AuditSpec
	Forms     []FormSpec
	Resources map[string]AppResource // by resource name
}

// AppResource is the same for one resource.
type AppResource struct {
	Label      string // what a record is called, and many of them
	Plural     string
	Unique     [][]string
	Visible    *VisibleSpec
	Actions    []ActionSpec
	History    *HistorySpec
	Audit      *bool
	Offers     []string            // of a solution: create = making a record is an action
	Editable   []string            // the statuses in which a record can be changed and deleted; none = all
	Fields     map[string]AppField // by attribute
	References map[string]AppReference
	// Collections are the same for the entries of its lists.
	Collections map[string]AppCollection
}

// AppCollection is what a list and the attributes of its entries are called.
type AppCollection struct {
	Label  string
	Fields map[string]AppField
}

// AppField is what the service does with an attribute by itself.
type AppField struct {
	Unique     bool
	Managed    bool
	Initial    any
	AutoNumber string
	Label      string            // what it is called
	Labels     map[string]string // what its values are called
	Format     string            // date, time or file: how the text is to be read
	Accept     []string
	MaxSizeKb  int
	Public     bool
	Personal   bool // the history of a process does not show it
}

// AppReference limits which records may be referred to.
type AppReference struct {
	Label       string
	Where       Condition // a value can be {same: path of the record that refers}
	From, Until string    // attributes that say when it can be
	Has         *HasSpec
	Managed     bool
	Mine        bool // whoever makes the record, when the request does not say
}

// HasSpec asks for a record that refers to the one that is chosen.
type HasSpec struct {
	Resource string    `json:"resource"`
	By       string    `json:"by"`
	From     string    `json:"from"`
	Until    string    `json:"until"`
	Where    Condition `json:"where"`
}

// Condition is attribute → the value it must have.
type Condition map[string]any

// Access is the access block.
type Access struct {
	Login struct {
		Resource string    `json:"resource"`
		Name     string    `json:"name"`
		Display  string    `json:"display"`
		Photo    string    `json:"photo"`
		Active   Condition `json:"active"`
	} `json:"login"`
	Role struct {
		Resource string    `json:"resource"`
		Active   Condition `json:"active"`
		Reach    string    `json:"reach"`
	} `json:"role"`
	Grant struct {
		Resource string `json:"resource"`
		User     string `json:"user"`
		Role     string `json:"role"`
		From     string `json:"from"`
		Until    string `json:"until"`
		Reason   string `json:"reason"`
	} `json:"grant"`
	Matrix struct {
		Resource string            `json:"resource"`
		Role     string            `json:"role"`
		Feature  string            `json:"feature"`
		Columns  map[string]string `json:"columns"`
		Buttons  *struct {
			List   string `json:"list"`
			Action string `json:"action"`
		} `json:"buttons"`
		Group string `json:"group"`
	} `json:"matrix"`
	// Features is feature id → column (or all, buttons) → collections and actions.
	Features map[string]map[string][]string `json:"features"`
	Place    *struct {
		Resource string         `json:"resource"`
		When     string         `json:"when"`
		Forms    map[string]any `json:"forms"` // "all", {is: ref} or {where: {place attribute: grant attribute}}
	} `json:"place"`
	Narrow *struct {
		Resource string `json:"resource"`
		Grant    string `json:"grant"`
		To       string `json:"to"`
	} `json:"narrow"`
	Keep   []string `json:"keep"`
	Review *struct {
		Period struct {
			Resource string   `json:"resource"`
			Open     string   `json:"open"`
			Closed   string   `json:"closed"`
			ClosedAt string   `json:"closedAt"`
			Reviewer string   `json:"reviewer"`
			Second   string   `json:"second"`
			Narrow   []string `json:"narrow"`
		} `json:"period"`
		Item struct {
			Resource     string `json:"resource"`
			Period       string `json:"period"`
			Grant        string `json:"grant"`
			Reviewer     string `json:"reviewer"`
			Decision     string `json:"decision"`
			Undecided    string `json:"undecided"`
			Fine         string `json:"fine"`
			Note         string `json:"note"`
			DecidedAt    string `json:"decidedAt"`
			Person       string `json:"person"`
			Role         string `json:"role"`
			Rights       string `json:"rights"`
			Place        string `json:"place"`
			Work         string `json:"work"`
			FollowUp     string `json:"followUp"`
			FollowUpNote string `json:"followUpNote"`
			Indicators   *struct {
				List string `json:"list"`
				Code string `json:"code"`
			} `json:"indicators"`
		} `json:"item"`
		Work *struct {
			Resource string `json:"resource"`
			User     string `json:"user"`
			Place    string `json:"place"`
			From     string `json:"from"`
			Until    string `json:"until"`
		} `json:"work"`
	} `json:"review"`
}

// VisibleSpec says which records of a resource a grant reaches.
type VisibleSpec struct {
	As    string `json:"as"`
	Own   string `json:"own"`
	Place string `json:"place"`
	Kind  string `json:"kind"`
}

// AskSpec is an attribute the user fills in for an action. One with a Type is no attribute: only the effects of the
// action use it, as ask.<Name>, and the rest of the block is about such a one.
type AskSpec struct {
	Name      string       `json:"name"`
	Optional  bool         `json:"optional"`
	Type      string       `json:"type"`
	Label     string       `json:"label"`
	Help      string       `json:"help"`
	Min       *json.Number `json:"min"`
	Max       *json.Number `json:"max"`
	MaxLength int          `json:"maxLength"`
}

// ActionSpec is one step a record can take.
type ActionSpec struct {
	Name   string    `json:"name"`
	Label  string    `json:"label"`
	Icon   string    `json:"icon"`
	Tone   string    `json:"tone"`
	Kind   string    `json:"kind"`
	From   []string  `json:"from"`
	To     string    `json:"to"`
	Ask    []AskSpec `json:"-"`
	RawAsk []any     `json:"ask"`
	Reason *struct {
		Label    string `json:"label"`
		Optional bool   `json:"optional"`
	} `json:"reason"`
	Set  map[string]any    `json:"set"`
	Next map[string]string `json:"next"`
	Once *struct {
		Status string `json:"status"`
		By     string `json:"by"`
	} `json:"once"`
	Confirm string `json:"confirm"`
	Done    string `json:"done"`
	// What only a solution makes something of (02-daftar-kemampuan.md, 3.3 and 3.5).
	Effects  []BehaviorEffect    `json:"effects"`
	Hint     string              `json:"hint"`
	Refusals map[string]string   `json:"refusals"`
	Undo     *BehaviorUndo       `json:"undo"`
	Example  *BehaviorExample    `json:"example"`
	Retired  *BehaviorRetirement `json:"retired"`
}

// HistorySpec is where the changes of a status are kept.
type HistorySpec struct {
	Resource string            `json:"resource"`
	Of       string            `json:"of"`
	From     string            `json:"from"`
	To       string            `json:"to"`
	At       string            `json:"at"`
	By       string            `json:"by"`
	Reason   string            `json:"reason"`
	Copy     map[string]string `json:"copy"`
}

// AuditSpec is where every change is written down.
type AuditSpec struct {
	Resource string `json:"resource"`
	At       string `json:"at"`
	Action   string `json:"action"`
	Type     string `json:"type"`
	Key      string `json:"key"`
	Name     string `json:"name"`
	Reason   string `json:"reason"`
	By       string `json:"by"`
	Changes  *struct {
		List      string `json:"list"`
		Attribute string `json:"attribute"`
		Old       string `json:"old"`
		New       string `json:"new"`
	} `json:"changes"`
}

// ListValue names a collection and the attribute of its entries that counts.
type ListValue struct {
	List  string `json:"list"`
	Value string `json:"value"`
}

// FormSpec is a screen to fill in, made from records.
type FormSpec struct {
	Name   string   `json:"name"`
	Record string   `json:"record"`
	Who    string   `json:"who"`
	Opens  string   `json:"opens"`
	Due    string   `json:"due"`
	Closes string   `json:"closes"`
	Place  []string `json:"place"`
	// Release gives work back that somebody can no longer do; nil = it stays with them.
	Release *struct {
		Reason string `json:"reason"`
		Moved  bool   `json:"moved"`
	} `json:"release"`
	// Expires closes work whose time is over before it was ever sent; nil = it stays as it is.
	Expires *struct {
		To     string `json:"to"`
		Reason string `json:"reason"`
	} `json:"expires"`
	// Checkers keeps work from being planned where nobody could look at it.
	Checkers *struct {
		Plan *struct {
			Resource string `json:"resource"`
			Of       string `json:"of"`
			Place    string `json:"place"`
			Until    string `json:"until"`
		} `json:"plan"`
	} `json:"checkers"`
	Status struct {
		Open    string `json:"open"`
		Filling string `json:"filling"`
		Review  string `json:"review"`
		Revise  string `json:"revise"`
		Done    string `json:"done"`
	} `json:"status"`
	Definition struct {
		Resource    string    `json:"resource"`
		By          string    `json:"by"`
		Drafts      string    `json:"drafts"`
		Review      Condition `json:"review"`
		Instruction string    `json:"instruction"`
		Lists       struct {
			Sections   string `json:"sections"`
			Fields     string `json:"fields"`
			Options    string `json:"options"`
			Files      string `json:"files"`
			Rules      string `json:"rules"`
			Conditions string `json:"conditions"`
		} `json:"lists"`
		Publish struct {
			From     string         `json:"from"`
			To       string         `json:"to"`
			Needs    []string       `json:"needs"`
			Ask      []AskSpec      `json:"-"`
			RawAsk   []any          `json:"ask"`
			Set      map[string]any `json:"set"`
			Replaces *struct {
				By string `json:"by"`
				To string `json:"to"`
			} `json:"replaces"`
			Activates *struct {
				Ref string         `json:"ref"`
				Set map[string]any `json:"set"`
			} `json:"activates"`
		} `json:"publish"`
	} `json:"definition"`
	Round struct {
		Resource  string            `json:"resource"`
		Of        string            `json:"of"`
		Number    string            `json:"number"`
		Code      string            `json:"code"`
		Started   string            `json:"started"`
		Saved     string            `json:"saved"`
		Submitted string            `json:"submitted"`
		By        string            `json:"by"`
		Note      string            `json:"note"`
		Hash      string            `json:"hash"`
		Copy      map[string]string `json:"copy"`
	} `json:"round"`
	Answer struct {
		Resource string    `json:"resource"`
		Of       string    `json:"of"`
		Field    string    `json:"field"`
		Value    string    `json:"value"`
		Many     ListValue `json:"many"`
		Hidden   string    `json:"hidden"`
		At       string    `json:"at"`
		By       string    `json:"by"`
	} `json:"answer"`
	Photo *struct {
		Resource string `json:"resource"`
		Of       string `json:"of"`
		Name     string `json:"name"`
		Type     string `json:"type"`
		Size     string `json:"size"`
		URL      string `json:"url"`
		At       string `json:"at"`
		Removed  string `json:"removed"`
		By       string `json:"by"`
	} `json:"photo"`
	Signature *struct {
		Resource string `json:"resource"`
		Of       string `json:"of"`
		URL      string `json:"url"`
		At       string `json:"at"`
		Removed  string `json:"removed"`
		By       string `json:"by"`
	} `json:"signature"`
	Decision *struct {
		Resource string `json:"resource"`
		Of       string `json:"of"`
		What     string `json:"what"`
		Approve  string `json:"approve"`
		Revise   string `json:"revise"`
		Note     string `json:"note"`
		At       string `json:"at"`
		By       string `json:"by"`
		Level    string `json:"level"`
		Fields   *struct {
			List string `json:"list"`
			Code string `json:"code"`
			Note string `json:"note"`
		} `json:"fields"`
	} `json:"decision"`
}

// Asks reads the short form (a name) and the long one ({name, optional}, or what is said of one that is no attribute).
func Asks(raw []any) []AskSpec {
	var out []AskSpec
	for _, r := range raw {
		switch v := r.(type) {
		case string:
			out = append(out, AskSpec{Name: v})
		case map[string]any:
			var ask AskSpec
			if text, err := json.Marshal(v); err == nil {
				_ = json.Unmarshal(text, &ask) // the schema has checked it
			}
			out = append(out, ask)
		}
	}
	return out
}
