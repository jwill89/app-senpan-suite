package forms

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

// CharacterAnswer is a character question's answer: the app's one way to record a
// participant, a name and a home world kept apart.
type CharacterAnswer struct {
	Name  string `json:"name"`
	World string `json:"world"`
}

// Visible is which sections and questions show, by key, given the answers so far. It
// runs once down the form: a condition names only questions above what it decides,
// and a question that doesn't show counts as unanswered, so a chain of conditions
// resolves in that one pass.
func Visible(def Definition, answers map[string]any) map[string]bool {
	return walk(def, answers).visible
}

// CheckResponse is the answers a response keeps, and what is wrong with it. Answers to
// questions that don't show are dropped, required holds only for questions that show,
// each answer must fit its question, and a key no question of the form has is refused.
// The answers kept are in their stored form: text trimmed, a number as a float64, a
// multiple choice as a []string, a character as a CharacterAnswer.
func CheckResponse(def Definition, answers map[string]any) (map[string]any, []Problem) {
	w := walk(def, answers)
	for key := range answers {
		if _, ok := w.questions[key]; !ok {
			w.problems = append(w.problems, Problem{Path: "answers." + key, Message: "This form has no such question."})
		}
	}
	return w.kept, w.problems
}

type walked struct {
	visible   map[string]bool
	kept      map[string]any
	questions map[string]Question
	problems  []Problem
}

func walk(def Definition, answers map[string]any) walked {
	w := walked{visible: map[string]bool{}, kept: map[string]any{}, questions: map[string]Question{}}
	for _, s := range def.Sections {
		shows := w.holds(s.ShowIf)
		w.visible[s.Key] = shows
		for _, q := range s.Questions {
			show := shows && w.holds(q.ShowIf)
			w.visible[q.Key] = show
			if !answerable(q.Type) {
				continue
			}
			w.questions[q.Key] = q
			if !show {
				continue
			}
			path := "answers." + q.Key
			value, answered, msg := answer(q, answers[q.Key])
			switch {
			case msg != "":
				w.problems = append(w.problems, Problem{Path: path, Message: msg})
			case answered:
				w.kept[q.Key] = value
			case q.Required:
				w.problems = append(w.problems, Problem{Path: path, Message: "This question needs an answer."})
			}
		}
	}
	return w
}

// holds reports whether cond holds on the answers kept so far; no condition always does.
func (w walked) holds(cond *Condition) bool {
	if cond == nil {
		return true
	}
	for _, r := range cond.Rules {
		ok := w.rule(r)
		if cond.Match == "any" && ok {
			return true
		}
		if cond.Match != "any" && !ok {
			return false
		}
	}
	return cond.Match != "any"
}

func (w walked) rule(r Rule) bool {
	q, known := w.questions[r.Question]
	value, answered := w.kept[r.Question]
	switch r.Op {
	case OpAnswered:
		return answered
	case OpNotAnswered:
		return !answered
	}
	if !known || !answered {
		return false
	}
	switch r.Op {
	case OpEquals:
		return equal(q, value, r.Value)
	case OpNotEquals:
		return !equal(q, value, r.Value)
	case OpIncludes, OpExcludes:
		picked, _ := value.([]string)
		want, _ := r.Value.(string)
		has := slices.Contains(picked, want)
		return has == (r.Op == OpIncludes)
	case OpMoreThan, OpLessThan, OpAtLeast, OpAtMost:
		cmp, ok := compare(q, value, r.Value)
		if !ok {
			return false
		}
		switch r.Op {
		case OpMoreThan:
			return cmp > 0
		case OpLessThan:
			return cmp < 0
		case OpAtLeast:
			return cmp >= 0
		default:
			return cmp <= 0
		}
	}
	return false
}

// equal reports whether a kept answer to q equals a rule's value.
func equal(q Question, value, want any) bool {
	switch q.Type {
	case ShortText:
		a, _ := value.(string)
		b, _ := want.(string)
		return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b))
	case Number, Scale, Date:
		cmp, ok := compare(q, value, want)
		return ok && cmp == 0
	case YesNo:
		a, okA := value.(bool)
		b, okB := want.(bool)
		return okA && okB && a == b
	default:
		a, okA := value.(string)
		b, okB := want.(string)
		return okA && okB && a == b
	}
}

// compare orders a kept answer to q against a rule's value: below 0 when the answer
// is less, 0 when equal, above 0 when more.
func compare(q Question, value, want any) (int, bool) {
	if q.Type == Date {
		a, okA := value.(string)
		b, okB := want.(string)
		return strings.Compare(a, b), okA && okB
	}
	a, okA := toNumber(value)
	b, okB := toNumber(want)
	switch {
	case !okA || !okB:
		return 0, false
	case a < b:
		return -1, true
	case a > b:
		return 1, true
	}
	return 0, true
}

// answer reads v as an answer to q: its stored form, whether it answers q at all
// (an empty text or no pick doesn't), and what is wrong with it.
func answer(q Question, v any) (any, bool, string) {
	if v == nil {
		return nil, false, ""
	}
	switch q.Type {
	case ShortText, LongText:
		s, ok := v.(string)
		if !ok {
			return nil, false, "Answer with text."
		}
		s = strings.TrimSpace(s)
		if limit := textLimit(q); utf8.RuneCountInString(s) > limit {
			return nil, false, fmt.Sprintf("This is at most %d characters.", limit)
		}
		return s, s != "", ""
	case Number:
		return numberAnswer(q, v)
	case SingleChoice, Dropdown:
		s, ok := v.(string)
		if !ok || (s != "" && !hasOption(q, s)) {
			return nil, false, "Pick one of the options."
		}
		return s, s != "", ""
	case MultiChoice:
		return picks(q, v)
	case YesNo:
		b, ok := v.(bool)
		if !ok {
			return nil, false, "Answer yes or no."
		}
		return b, true, ""
	case Scale:
		n, ok := toNumber(v)
		from, to := scaleRange(q)
		if !ok || n != math.Trunc(n) || n < float64(from) || n > float64(to) {
			return nil, false, fmt.Sprintf("Pick a number from %d to %d.", from, to)
		}
		return n, true, ""
	case Date:
		return dateAnswer(q, v)
	case Character:
		return characterAnswer(v)
	}
	return nil, false, "This question takes no answer."
}

func numberAnswer(q Question, v any) (any, bool, string) {
	n, ok := toNumber(v)
	if !ok {
		return nil, false, "Answer with a number."
	}
	s := q.Settings
	if s == nil {
		s = &QuestionSettings{}
	}
	switch {
	case s.Whole && n != math.Trunc(n):
		return nil, false, "Answer with a whole number."
	case s.Min != nil && n < *s.Min:
		return nil, false, "The least this takes is " + formatNumber(*s.Min) + "."
	case s.Max != nil && n > *s.Max:
		return nil, false, "The most this takes is " + formatNumber(*s.Max) + "."
	}
	return n, true, ""
}

func picks(q Question, v any) (any, bool, string) {
	list, ok := v.([]any)
	if !ok {
		if strs, isStrings := v.([]string); isStrings {
			list = make([]any, len(strs))
			for i, s := range strs {
				list[i] = s
			}
			ok = true
		}
	}
	if !ok {
		return nil, false, "Pick from the options."
	}
	picked := make([]string, 0, len(list))
	for _, item := range list {
		key, isString := item.(string)
		if !isString || !hasOption(q, key) || slices.Contains(picked, key) {
			return nil, false, "Pick from the options, each once."
		}
		picked = append(picked, key)
	}
	if len(picked) == 0 {
		return nil, false, ""
	}
	if s := q.Settings; s != nil {
		if s.MinPicks > 0 && len(picked) < s.MinPicks {
			return nil, false, fmt.Sprintf("Pick at least %d.", s.MinPicks)
		}
		if s.MaxPicks > 0 && len(picked) > s.MaxPicks {
			return nil, false, fmt.Sprintf("Pick at most %d.", s.MaxPicks)
		}
	}
	return picked, true, ""
}

func dateAnswer(q Question, v any) (any, bool, string) {
	s, ok := v.(string)
	if !ok {
		return nil, false, "Give a date."
	}
	if s == "" {
		return nil, false, ""
	}
	if _, valid := parseDate(s); !valid {
		return nil, false, "Give a date."
	}
	if q.Settings != nil {
		if e := q.Settings.Earliest; e != "" && s < e {
			return nil, false, "The earliest date this takes is " + e + "."
		}
		if l := q.Settings.Latest; l != "" && s > l {
			return nil, false, "The latest date this takes is " + l + "."
		}
	}
	return s, true, ""
}

func characterAnswer(v any) (any, bool, string) {
	var name, world string
	switch x := v.(type) {
	case map[string]any:
		for k, field := range x {
			s, ok := field.(string)
			switch {
			case !ok:
				return nil, false, "Give the character's name and world."
			case k == "name":
				name = s
			case k == "world":
				world = s
			default:
				return nil, false, "Give the character's name and world."
			}
		}
	case CharacterAnswer:
		name, world = x.Name, x.World
	default:
		return nil, false, "Give the character's name and world."
	}
	name, world = strings.TrimSpace(name), strings.TrimSpace(world)
	switch {
	case name == "" && world == "":
		return nil, false, ""
	case name == "" || world == "":
		return nil, false, "Give both the character's name and their world."
	case utf8.RuneCountInString(name) > MaxNameLength || utf8.RuneCountInString(world) > MaxNameLength:
		return nil, false, fmt.Sprintf("A name and a world are at most %d characters each.", MaxNameLength)
	}
	return CharacterAnswer{Name: name, World: world}, true, ""
}

// formatNumber writes n as briefly as it reads: 3, 2.5, -0.25.
func formatNumber(n float64) string { return strconv.FormatFloat(n, 'f', -1, 64) }
