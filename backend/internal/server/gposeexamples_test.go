package server_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
	"time"
)

// A booth's example gposes are pictures from the image library: the save names them by
// path, in order, and the booth and its public page show them so, the first on its card.
// A booth shows twelve at most, each once; deleting the booth leaves the library's
// pictures alone.
func TestGposeExamples(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	typeID := env.createGposeType(t, "Solo")
	types := []map[string]any{{"typeId": typeID, "price": 0}}
	examples := []string{"images/raffles/b.png", " images/gpose_examples/a.webp "}
	id := env.createGposeBooth(t, map[string]any{"types": types, "examples": examples})

	want := []any{"images/raffles/b.png", "images/gpose_examples/a.webp"}
	var booth map[string]any
	decodeInto(t, env.get(t, gposeBoothPath(id, "")), http.StatusOK, &booth)
	if got := booth["examples"].([]any); !slices.Equal(got, want) {
		t.Errorf("staff examples = %v; want %v", got, want)
	}
	// The list leaves the examples out but names the first, for the booth's card; a
	// booth with none names nothing.
	bare := env.createGposeBooth(t, map[string]any{"types": types})
	var list struct {
		Booths []map[string]any `json:"booths"`
	}
	decodeInto(t, env.get(t, "/api/v1/gpose-booths"), http.StatusOK, &list)
	covers := map[int]any{}
	for _, b := range list.Booths {
		covers[num(b["id"])] = b["coverImage"]
		if n := len(b["examples"].([]any)); n != 0 {
			t.Errorf("booth %v lists %d examples; want none in a list", b["id"], n)
		}
	}
	if covers[id] != "images/raffles/b.png" || covers[bare] != "" {
		t.Errorf("list covers = %v; want the first example, and none for a booth without", covers)
	}
	env.signOut(t)
	var public map[string]any
	decodeInto(t, env.get(t, gposeBoothPath(id, "/public")), http.StatusOK, &public)
	if got := public["examples"].([]any); !slices.Equal(got, want) {
		t.Errorf("public examples = %v; want %v", got, want)
	}
	env.loginAdmin(t)

	// A save replaces them, in its order.
	put := gposeBoothBody(map[string]any{"types": types, "examples": []string{"images/gpose_examples/a.webp"}})
	decodeInto(t, env.putJSON(t, gposeBoothPath(id, ""), put), http.StatusOK, &booth)
	if got := booth["examples"].([]any); !slices.Equal(got, []any{"images/gpose_examples/a.webp"}) {
		t.Errorf("after the save: %v", got)
	}
	if booth["coverImage"] != "images/gpose_examples/a.webp" {
		t.Errorf("after the save, coverImage = %v; want the new first example", booth["coverImage"])
	}

	many := make([]string, 13)
	for i := range many {
		many[i] = fmt.Sprintf("images/raffles/%d.png", i)
	}
	for _, c := range []struct {
		name     string
		examples []string
	}{
		{"thirteen", many},
		{"one twice", []string{"images/raffles/a.png", "images/raffles/a.png"}},
		{"a blank one", []string{"  "}},
	} {
		body := gposeBoothBody(map[string]any{"types": types, "examples": c.examples})
		if got := status(env.putJSON(t, gposeBoothPath(id, ""), body)); got != http.StatusUnprocessableEntity {
			t.Errorf("%s: %d, want 422", c.name, got)
		}
	}
	// One picture may serve two booths.
	other := env.createGposeBooth(t, map[string]any{"types": types, "examples": []string{"images/gpose_examples/a.webp"}})
	if got := status(env.del(t, gposeBoothPath(other, ""))); got != http.StatusNoContent {
		t.Fatalf("delete booth: %d, want 204", got)
	}
}

// A booth's page can pick from the image library, and upload to it only with the
// Images page, as every page with a picture field.
func TestGposeBoothReadsTheImageLibrary(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	addAccount(t, env, "gposer", "correct horse battery", []string{"festival-gpose"})
	env.signIn(t, "gposer", "correct horse battery")
	decodeInto(t, env.get(t, "/api/v1/image-categories"), http.StatusOK, nil)
	if got := status(env.postJSON(t, "/api/v1/image-categories", map[string]any{"name": "Gposes"})); got != http.StatusForbidden {
		t.Errorf("making a category with the Gpose Booth page alone: %d, want 403", got)
	}
}

// A booth takes sign-ups only inside its open window. Before it, visitors don't see it
// at all; past it, the booth's page and lookup still answer, so the people in line
// keep their places in view, but it takes no sign-ups and leaves the public list.
func TestGposeBoothWindow(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	typeID := env.createGposeType(t, "Solo")
	types := []map[string]any{{"typeId": typeID, "price": 0}}
	start := time.Now().UTC()
	hour := func(h int) string { return start.Add(time.Duration(h) * time.Hour).Format(time.RFC3339) }

	// The window is checked on save.
	for _, c := range []map[string]any{
		{"availableFrom": "tomorrow"},
		{"availableFrom": hour(2), "availableTo": hour(1)},
	} {
		c["types"] = types
		if got := status(env.postJSON(t, "/api/v1/gpose-booths", gposeBoothBody(c))); got != http.StatusUnprocessableEntity {
			t.Errorf("window %v: %d, want 422", c, got)
		}
	}

	later := env.createGposeBooth(t, map[string]any{"types": types, "availableFrom": hour(1)})
	var staff map[string]any
	decodeInto(t, env.get(t, gposeBoothPath(later, "")), http.StatusOK, &staff)
	if staff["availableFrom"] != hour(1) || staff["availableTo"] != nil {
		t.Errorf("window as stored: %v to %v", staff["availableFrom"], staff["availableTo"])
	}
	now := env.createGposeBooth(t, map[string]any{"types": types, "availableFrom": hour(-1), "availableTo": hour(1)})
	signedUp := env.createGposeBooth(t, map[string]any{"types": types})
	if got := status(env.gposeSignUp(t, signedUp, gposeSignUpBody("Aya Lantern", "Balmung", typeID, nil))); got != http.StatusCreated {
		t.Fatalf("sign-up: %d, want 201", got)
	}
	// Its window ends: the line stays in view.
	ended := gposeBoothBody(map[string]any{"types": types, "availableFrom": hour(-2), "availableTo": hour(-1)})
	decodeInto(t, env.putJSON(t, gposeBoothPath(signedUp, ""), ended), http.StatusOK, nil)
	env.signOut(t)

	var list struct {
		Booths []map[string]any `json:"booths"`
	}
	decodeInto(t, env.get(t, "/api/v1/gpose-booths/public"), http.StatusOK, &list)
	if len(list.Booths) != 1 || num(list.Booths[0]["id"]) != now {
		t.Errorf("public list = %v; want only the booth inside its window", list.Booths)
	}
	if got := status(env.get(t, gposeBoothPath(later, "/public"))); got != http.StatusNotFound {
		t.Errorf("a booth not open yet: %d, want 404", got)
	}
	if got := status(env.gposeSignUp(t, later, gposeSignUpBody("Bo", "Balmung", typeID, nil))); got != http.StatusNotFound {
		t.Errorf("signing up before the window: %d, want 404", got)
	}

	var past map[string]any
	decodeInto(t, env.get(t, gposeBoothPath(signedUp, "/public")), http.StatusOK, &past)
	if past["takingSignups"] != false {
		t.Errorf("past its window, takingSignups = %v", past["takingSignups"])
	}
	if got := status(env.gposeSignUp(t, signedUp, gposeSignUpBody("Bo", "Balmung", typeID, nil))); got != http.StatusConflict {
		t.Errorf("signing up past the window: %d, want 409", got)
	}
	var mine struct {
		Signups []map[string]any `json:"signups"`
	}
	lookup := map[string]any{"characterName": "Aya Lantern", "world": "Balmung"}
	decodeInto(t, env.postJSON(t, gposeBoothPath(signedUp, "/lookup"), lookup), http.StatusOK, &mine)
	if len(mine.Signups) != 1 {
		t.Errorf("past the window, the visitor's sign-ups = %v", mine.Signups)
	}

	var open map[string]any
	decodeInto(t, env.get(t, gposeBoothPath(now, "/public")), http.StatusOK, &open)
	if open["takingSignups"] != true {
		t.Errorf("inside its window, takingSignups = %v", open["takingSignups"])
	}
}
