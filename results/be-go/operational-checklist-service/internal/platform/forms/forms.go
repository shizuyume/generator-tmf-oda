// Package forms decides what a form made from records shows, requires and accepts.
// It knows nothing of the database or of HTTP. The frontend has the same rules
// (src/fill/engine.ts); both are tested with testdata/vectors.json, and described in
// docs/app-contract.md, 8, of the generator.
package forms

// Definition is a form: sections, the fields in them, and rules about both.
type Definition struct {
	Sections   []Section   `json:"sections"`
	Fields     []Field     `json:"fields"`
	Options    []Option    `json:"options"`
	Files      []FileType  `json:"files"`
	Rules      []Rule      `json:"rules"`
	Conditions []Condition `json:"conditions"`
}

type Section struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
}

type Field struct {
	Code          string `json:"code"`
	SectionCode   string `json:"sectionCode"`
	Type          string `json:"type"`
	Label         string `json:"label"`
	Content       string `json:"content,omitempty"`
	Placeholder   string `json:"placeholder,omitempty"`
	Required      bool   `json:"required,omitempty"`
	DefaultValue  string `json:"defaultValue,omitempty"`
	MinValue      string `json:"minValue,omitempty"`
	MaxValue      string `json:"maxValue,omitempty"`
	Unit          string `json:"unit,omitempty"`
	DecimalPlaces *int64 `json:"decimalPlaces,omitempty"`
	Format        string `json:"format,omitempty"`
	MinFiles      *int64 `json:"minFiles,omitempty"`
	MaxFiles      *int64 `json:"maxFiles,omitempty"`
	MaxFileSizeKb *int64 `json:"maxFileSizeKb,omitempty"`
}

type Option struct {
	FieldCode string `json:"fieldCode"`
	Value     string `json:"value"`
	Label     string `json:"label"`
}

type FileType struct {
	FieldCode string `json:"fieldCode"`
	MimeType  string `json:"mimeType"`
}

type Rule struct {
	Code              string `json:"code"`
	Action            string `json:"action"`
	TargetFieldCode   string `json:"targetFieldCode,omitempty"`
	TargetSectionCode string `json:"targetSectionCode,omitempty"`
	Conjunction       string `json:"conjunction,omitempty"`
}

type Condition struct {
	RuleCode         string `json:"ruleCode"`
	TriggerFieldCode string `json:"triggerFieldCode"`
	Operator         string `json:"operator"`
	Value            string `json:"value,omitempty"`
	ValueTo          string `json:"valueTo,omitempty"`
}
