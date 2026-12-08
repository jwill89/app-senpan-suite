// Package forms holds the rules of a staff-built form that need no database, clock or
// network: what a form's definition may hold, which of its questions show given the
// answers so far, whether a response is complete, and how responses read in a table.
//
// The SPA mirrors the visibility and answer rules (frontend/src/lib/formLogic.ts) so a
// page shows and checks what the server will; both test suites read
// testdata/visibility.json, so the two can't drift apart unnoticed.
package forms

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Format is the definition format this server reads and writes.
const Format = 1

// The question types.
const (
	ShortText    = "short_text"
	LongText     = "long_text"
	Number       = "number"
	SingleChoice = "single_choice"
	Dropdown     = "dropdown"
	MultiChoice  = "multi_choice"
	YesNo        = "yes_no"
	Scale        = "scale"
	Date         = "date"
	Character    = "character"
	// Statement is Markdown text between questions, which takes no answer.
	Statement = "statement"
)

// The operators a condition's rule may use.
const (
	OpAnswered    = "answered"
	OpNotAnswered = "not_answered"
	OpEquals      = "equals"
	OpNotEquals   = "not_equals"
	OpIncludes    = "includes"
	OpExcludes    = "excludes"
	OpMoreThan    = "more_than"
	OpLessThan    = "less_than"
	OpAtLeast     = "at_least"
	OpAtMost      = "at_most"
)

// The limits a definition is held to.
const (
	MaxSections        = 50
	MaxQuestions       = 200
	MaxOptions         = 50
	MaxRules           = 10
	MaxDefinitionBytes = 256 << 10
	// MaxShortText and MaxLongText are the most characters a text answer may hold,
	// and the most a question's own limit may be set to.
	MaxShortText = 500
	MaxLongText  = 5000
	// MaxNameLength is the most characters a character's name or world may hold.
	MaxNameLength = 60
)

// Definition is a form's sections and questions, as one revision holds them.
type Definition struct {
	V        int       `json:"v" minimum:"1" maximum:"1" doc:"The definition's format: 1."`
	Sections []Section `json:"sections" nullable:"false" maxItems:"50" doc:"The form's sections, in order. Every one shows on the one page, headed by its title."`
}

// Section is a headed group of questions.
type Section struct {
	Key         string     `json:"key" pattern:"^[a-z0-9]{8}$" patternDescription:"8 lowercase letters and digits" doc:"The section's key: made by the builder, never changed by an edit, unique in the form."`
	Title       string     `json:"title" maxLength:"200" doc:"Its heading; empty for none."`
	Description string     `json:"description" maxLength:"5000" doc:"Text under its heading (Markdown); empty for none."`
	ShowIf      *Condition `json:"showIf,omitempty" doc:"Show the section only when this holds; left out to always show it."`
	Questions   []Question `json:"questions" nullable:"false" maxItems:"200" doc:"Its questions, in order."`
}

// Question is one question, or a statement between questions.
type Question struct {
	Key      string            `json:"key" pattern:"^[a-z0-9]{8}$" patternDescription:"8 lowercase letters and digits" doc:"The question's key: made by the builder, never changed by an edit, unique in the form. Answers and conditions name it."`
	Type     string            `json:"type" enum:"short_text,long_text,number,single_choice,dropdown,multi_choice,yes_no,scale,date,character,statement" doc:"What it asks for. Once it has answers, its type can't change."`
	Label    string            `json:"label" maxLength:"5000" doc:"The question (to 500 characters), or a statement's text (Markdown, to 5,000)."`
	Help     string            `json:"help" maxLength:"2000" doc:"Help shown under it (Markdown); empty for none."`
	Required bool              `json:"required" doc:"Whether it must be answered when it shows. Never for a statement."`
	Options  []Option          `json:"options,omitempty" maxItems:"50" doc:"The choices of a single choice, dropdown or multiple choice question, in order; dropped from any other type."`
	Settings *QuestionSettings `json:"settings,omitempty" doc:"Settings its type takes; those another type takes are dropped on save."`
	ShowIf   *Condition        `json:"showIf,omitempty" doc:"Show the question only when this holds; left out to always show it."`
}

// Option is one choice of a choice question.
type Option struct {
	Key   string `json:"key" pattern:"^[a-z0-9]{8}$" patternDescription:"8 lowercase letters and digits" doc:"The option's key: answers and conditions name it, so renaming the option keeps them."`
	Label string `json:"label" maxLength:"200" doc:"What it says."`
}

// QuestionSettings are the settings a question's type takes. Each type reads only its own.
type QuestionSettings struct {
	MaxLength   int      `json:"maxLength,omitempty" minimum:"0" maximum:"5000" doc:"Short and long text: the most characters an answer may hold (to 500 for short text, 5,000 for long); 0 for that limit."`
	Placeholder string   `json:"placeholder,omitempty" maxLength:"200" doc:"Short text: the hint shown in the empty box."`
	Min         *float64 `json:"min,omitempty" nullable:"true" doc:"Number: the least an answer may be; null for none."`
	Max         *float64 `json:"max,omitempty" nullable:"true" doc:"Number: the most an answer may be; null for none."`
	Whole       bool     `json:"whole,omitempty" doc:"Number: whether only whole numbers are taken."`
	MinPicks    int      `json:"minPicks,omitempty" minimum:"0" maximum:"50" doc:"Multiple choice: the fewest picks an answer may hold; 0 for none."`
	MaxPicks    int      `json:"maxPicks,omitempty" minimum:"0" maximum:"50" doc:"Multiple choice: the most picks an answer may hold; 0 for no limit."`
	From        int      `json:"from,omitempty" minimum:"0" maximum:"1" doc:"Scale: where it starts, 0 or 1."`
	To          int      `json:"to,omitempty" minimum:"0" maximum:"10" doc:"Scale: where it ends, 2 to 10."`
	LowLabel    string   `json:"lowLabel,omitempty" maxLength:"100" doc:"Scale: the words at its low end."`
	HighLabel   string   `json:"highLabel,omitempty" maxLength:"100" doc:"Scale: the words at its high end."`
	Earliest    string   `json:"earliest,omitempty" maxLength:"10" doc:"Date: the earliest date taken, YYYY-MM-DD."`
	Latest      string   `json:"latest,omitempty" maxLength:"10" doc:"Date: the latest date taken, YYYY-MM-DD."`
}

// Condition decides whether a section or question shows.
type Condition struct {
	Match string `json:"match" enum:"all,any" doc:"all: every rule must hold; any: one is enough."`
	Rules []Rule `json:"rules" nullable:"false" minItems:"1" maxItems:"10" doc:"The rules, each about a question above it."`
}

// Rule is one test of an earlier question's answer.
type Rule struct {
	Question string `json:"question" pattern:"^[a-z0-9]{8}$" patternDescription:"8 lowercase letters and digits" doc:"The key of a question above the section or question this decides: in an earlier section, or above it in its own."`
	Op       string `json:"op" enum:"answered,not_answered,equals,not_equals,includes,excludes,more_than,less_than,at_least,at_most" doc:"answered and not_answered take no value. equals and not_equals: single choice, dropdown, yes/no, number, scale, date and short text (ignoring case). includes and excludes: multiple choice. more_than, less_than, at_least and at_most: number, scale and date. A rule other than not_answered holds only when the question is answered."`
	Value    any    `json:"value,omitempty" doc:"What the answer is tested against: an option's key, true or false, a number, a date (YYYY-MM-DD) or text, as the question's type takes."`
}

// Problem is one thing wrong with a definition or a response: where it is, as a path
// from the definition's or the response's root, and what is wrong.
type Problem struct {
	Path    string
	Message string
}

// keyPattern is the form every key takes.
var keyPattern = regexp.MustCompile(`^[a-z0-9]{8}$`)

// answerable reports whether a question of type t takes an answer.
func answerable(t string) bool { return t != Statement && knownType(t) }

func knownType(t string) bool {
	switch t {
	case ShortText, LongText, Number, SingleChoice, Dropdown, MultiChoice, YesNo, Scale, Date, Character, Statement:
		return true
	}
	return false
}

// hasOptions reports whether a question of type t has options.
func hasOptions(t string) bool { return t == SingleChoice || t == Dropdown || t == MultiChoice }

// opsFor are the operators a rule about a question of type t may use.
func opsFor(t string) []string {
	ops := []string{OpAnswered, OpNotAnswered}
	switch t {
	case SingleChoice, Dropdown, YesNo, ShortText:
		ops = append(ops, OpEquals, OpNotEquals)
	case Number, Scale, Date:
		ops = append(ops, OpEquals, OpNotEquals, OpMoreThan, OpLessThan, OpAtLeast, OpAtMost)
	case MultiChoice:
		ops = append(ops, OpIncludes, OpExcludes)
	}
	return ops
}

// textLimit is the most characters a text question's answer may hold.
func textLimit(q Question) int {
	limit := MaxShortText
	if q.Type == LongText {
		limit = MaxLongText
	}
	if q.Settings != nil && q.Settings.MaxLength > 0 && q.Settings.MaxLength < limit {
		return q.Settings.MaxLength
	}
	return limit
}

// scaleRange is a scale question's ends.
func scaleRange(q Question) (from, to int) {
	if q.Settings == nil {
		return 0, 0
	}
	return q.Settings.From, q.Settings.To
}

// parseDate reads a YYYY-MM-DD date.
func parseDate(s string) (time.Time, bool) {
	t, err := time.Parse(time.DateOnly, s)
	return t, err == nil && len(s) == len(time.DateOnly)
}

// Check normalizes def and reports what is wrong with it. The normalized definition
// keeps only what each question's type takes (options on a choice question, its own
// settings) with its text trimmed, so two saves of the same form compare equal.
func Check(def Definition) (Definition, []Problem) {
	c := checker{seen: map[string]Question{}, keys: map[string]bool{}}
	out := Definition{V: def.V, Sections: make([]Section, 0, len(def.Sections))}
	if def.V != Format {
		c.add("v", "This form was saved in a format this server doesn't read. Reload the page.")
	}
	switch {
	case len(def.Sections) == 0:
		c.add("sections", "A form needs a section.")
	case len(def.Sections) > MaxSections:
		c.add("sections", fmt.Sprintf("A form holds at most %d sections.", MaxSections))
	}
	questions := 0
	for _, s := range def.Sections {
		questions += len(s.Questions)
	}
	if questions > MaxQuestions {
		c.add("sections", fmt.Sprintf("A form holds at most %d questions.", MaxQuestions))
	}
	for i, s := range def.Sections {
		out.Sections = append(out.Sections, c.section(fmt.Sprintf("sections[%d]", i), s))
	}
	return out, c.problems
}

type checker struct {
	problems []Problem
	// seen are the questions above the one being checked, by key.
	seen map[string]Question
	// keys are every key met so far.
	keys map[string]bool
}

func (c *checker) add(path, msg string) {
	c.problems = append(c.problems, Problem{Path: path, Message: msg})
}

// key checks a section's, question's or option's key.
func (c *checker) key(path, key string) {
	switch {
	case !keyPattern.MatchString(key):
		c.add(path, "A key is 8 lowercase letters and digits.")
	case c.keys[key]:
		c.add(path, "This key is used twice in the form.")
	}
	c.keys[key] = true
}

func (c *checker) section(path string, s Section) Section {
	c.key(path+".key", s.Key)
	out := Section{
		Key: s.Key, Title: strings.TrimSpace(s.Title), Description: strings.TrimSpace(s.Description),
		Questions: make([]Question, 0, len(s.Questions)),
	}
	if utf8.RuneCountInString(out.Title) > 200 {
		c.add(path+".title", "A section's title is at most 200 characters.")
	}
	// A section's condition names questions in earlier sections only, so it is
	// checked before this section's own questions are seen.
	out.ShowIf = c.condition(path+".showIf", s.ShowIf)
	for i, q := range s.Questions {
		out.Questions = append(out.Questions, c.question(fmt.Sprintf("%s.questions[%d]", path, i), q))
	}
	return out
}

func (c *checker) question(path string, q Question) Question {
	c.key(path+".key", q.Key)
	out := Question{
		Key: q.Key, Type: q.Type, Label: strings.TrimSpace(q.Label), Help: strings.TrimSpace(q.Help),
		Required: q.Required && q.Type != Statement,
	}
	if !knownType(q.Type) {
		c.add(path+".type", "This isn't a question type the form builder knows.")
		return out
	}
	labelMax := 500
	if q.Type == Statement {
		labelMax = 5000
	}
	switch {
	case out.Label == "" && q.Type == Statement:
		c.add(path+".label", "A statement needs its text.")
	case out.Label == "":
		c.add(path+".label", "A question needs its text.")
	case utf8.RuneCountInString(out.Label) > labelMax:
		c.add(path+".label", fmt.Sprintf("This is at most %d characters.", labelMax))
	}
	if hasOptions(q.Type) {
		out.Options = c.options(path+".options", q.Options)
	}
	out.Settings = c.settings(path+".settings", q.Type, q.Settings, len(out.Options))
	out.ShowIf = c.condition(path+".showIf", q.ShowIf)
	if answerable(q.Type) {
		c.seen[q.Key] = out
	}
	return out
}

func (c *checker) options(path string, opts []Option) []Option {
	switch {
	case len(opts) == 0:
		c.add(path, "A choice question needs an option.")
	case len(opts) > MaxOptions:
		c.add(path, fmt.Sprintf("A question has at most %d options.", MaxOptions))
	}
	out := make([]Option, 0, len(opts))
	for i, o := range opts {
		p := fmt.Sprintf("%s[%d]", path, i)
		c.key(p+".key", o.Key)
		label := strings.TrimSpace(o.Label)
		switch {
		case label == "":
			c.add(p+".label", "An option needs its text.")
		case utf8.RuneCountInString(label) > 200:
			c.add(p+".label", "An option is at most 200 characters.")
		}
		out = append(out, Option{Key: o.Key, Label: label})
	}
	return out
}

// settings keeps the settings type t takes and checks them; nil when it takes none.
func (c *checker) settings(path, t string, s *QuestionSettings, options int) *QuestionSettings {
	if s == nil {
		s = &QuestionSettings{}
	}
	var out QuestionSettings
	switch t {
	case ShortText, LongText:
		limit := MaxShortText
		if t == LongText {
			limit = MaxLongText
		}
		out.MaxLength = s.MaxLength
		if s.MaxLength < 0 || s.MaxLength > limit {
			c.add(path+".maxLength", fmt.Sprintf("The most characters is between 1 and %d, or 0 for that.", limit))
		}
		if t == ShortText {
			out.Placeholder = strings.TrimSpace(s.Placeholder)
		}
	case Number:
		out.Min, out.Max, out.Whole = s.Min, s.Max, s.Whole
		for _, v := range []*float64{s.Min, s.Max} {
			if v != nil && (math.IsNaN(*v) || math.IsInf(*v, 0)) {
				c.add(path, "The least and most are numbers.")
			}
		}
		if s.Min != nil && s.Max != nil && *s.Min > *s.Max {
			c.add(path+".max", "The most can't be below the least.")
		}
	case MultiChoice:
		out.MinPicks, out.MaxPicks = s.MinPicks, s.MaxPicks
		switch {
		case s.MinPicks < 0 || s.MinPicks > options:
			c.add(path+".minPicks", "The fewest picks can't be more than the options.")
		case s.MaxPicks < 0 || s.MaxPicks > options:
			c.add(path+".maxPicks", "The most picks can't be more than the options.")
		case s.MaxPicks > 0 && s.MinPicks > s.MaxPicks:
			c.add(path+".maxPicks", "The most picks can't be fewer than the fewest.")
		}
	case Scale:
		out.From, out.To = s.From, s.To
		out.LowLabel, out.HighLabel = strings.TrimSpace(s.LowLabel), strings.TrimSpace(s.HighLabel)
		if s.From != 0 && s.From != 1 {
			c.add(path+".from", "A scale starts at 0 or 1.")
		}
		if s.To < 2 || s.To > 10 {
			c.add(path+".to", "A scale ends at 2 to 10.")
		}
	case Date:
		out.Earliest, out.Latest = s.Earliest, s.Latest
		earliest, okE := parseDate(s.Earliest)
		latest, okL := parseDate(s.Latest)
		if s.Earliest != "" && !okE {
			c.add(path+".earliest", "Give a date as YYYY-MM-DD.")
		}
		if s.Latest != "" && !okL {
			c.add(path+".latest", "Give a date as YYYY-MM-DD.")
		}
		if okE && okL && latest.Before(earliest) {
			c.add(path+".latest", "The latest date can't be before the earliest.")
		}
	}
	if out == (QuestionSettings{}) {
		return nil
	}
	return &out
}

func (c *checker) condition(path string, cond *Condition) *Condition {
	if cond == nil {
		return nil
	}
	out := Condition{Match: cond.Match, Rules: make([]Rule, 0, len(cond.Rules))}
	if cond.Match != "all" && cond.Match != "any" {
		c.add(path+".match", "A condition matches all of its rules or any.")
	}
	switch {
	case len(cond.Rules) == 0:
		c.add(path+".rules", "A condition needs a rule.")
	case len(cond.Rules) > MaxRules:
		c.add(path+".rules", fmt.Sprintf("A condition has at most %d rules.", MaxRules))
	}
	for i, r := range cond.Rules {
		out.Rules = append(out.Rules, c.rule(fmt.Sprintf("%s.rules[%d]", path, i), r))
	}
	return &out
}

func (c *checker) rule(path string, r Rule) Rule {
	q, ok := c.seen[r.Question]
	if !ok {
		c.add(path+".question", "A condition can only name a question above what it decides.")
		return r
	}
	if !slices.Contains(opsFor(q.Type), r.Op) {
		c.add(path+".op", "This test doesn't apply to that question's type.")
		return r
	}
	out := Rule{Question: r.Question, Op: r.Op}
	if r.Op == OpAnswered || r.Op == OpNotAnswered {
		if r.Value != nil {
			c.add(path+".value", "This test takes no value.")
		}
		return out
	}
	value, msg := ruleValue(q, r.Value)
	if msg != "" {
		c.add(path+".value", msg)
		return r
	}
	out.Value = value
	return out
}

// ruleValue checks the value a rule tests q's answer against, normalized.
func ruleValue(q Question, v any) (any, string) {
	switch q.Type {
	case SingleChoice, Dropdown, MultiChoice:
		s, ok := v.(string)
		if !ok || !hasOption(q, s) {
			return nil, "Pick one of that question's options."
		}
		return s, ""
	case YesNo:
		b, ok := v.(bool)
		if !ok {
			return nil, "Pick yes or no."
		}
		return b, ""
	case Number:
		n, ok := toNumber(v)
		if !ok {
			return nil, "Give a number."
		}
		return n, ""
	case Scale:
		n, ok := toNumber(v)
		from, to := scaleRange(q)
		if !ok || n != math.Trunc(n) || n < float64(from) || n > float64(to) {
			return nil, fmt.Sprintf("Give a whole number from %d to %d.", from, to)
		}
		return n, ""
	case Date:
		s, ok := v.(string)
		if _, valid := parseDate(s); !ok || !valid {
			return nil, "Give a date as YYYY-MM-DD."
		}
		return s, ""
	case ShortText:
		s, ok := v.(string)
		s = strings.TrimSpace(s)
		if !ok || s == "" || utf8.RuneCountInString(s) > MaxShortText {
			return nil, fmt.Sprintf("Give the text to compare, at most %d characters.", MaxShortText)
		}
		return s, ""
	}
	return nil, "This test doesn't apply to that question's type."
}

func hasOption(q Question, key string) bool {
	for _, o := range q.Options {
		if o.Key == key {
			return true
		}
	}
	return false
}

// toNumber reads a number a definition or a response holds: float64 from JSON, or an
// integer from Go.
func toNumber(v any) (float64, bool) {
	var n float64
	switch x := v.(type) {
	case float64:
		n = x
	case int:
		n = float64(x)
	case int64:
		n = float64(x)
	default:
		return 0, false
	}
	return n, !math.IsNaN(n) && !math.IsInf(n, 0)
}
