package discord_test

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
	"time"

	"app-suite/internal/affiliates"
	"app-suite/internal/announcements"
	"app-suite/internal/bookclubs"
	"app-suite/internal/discord"
	"app-suite/internal/schedule"
	"app-suite/internal/tearooms"
)

// posts is testdata/posts.json: each kind of record a form edits, and the message it
// posts. frontend/src/lib/discordPosts.ts, which previews the message on the form, is
// tested against the same file, so the two can't drift.
type posts struct {
	Now   time.Time `json:"now"`
	Site  string    `json:"site"`
	Roles []struct {
		ID     int64  `json:"id"`
		RoleID string `json:"roleId"`
	} `json:"roles"`
	Cases []struct {
		Name  string          `json:"name"`
		Kind  string          `json:"kind"`
		Input json.RawMessage `json:"input"`
		Post  any             `json:"post"`
	} `json:"cases"`
}

func TestPostsMatchThePreview(t *testing.T) {
	raw, err := os.ReadFile("testdata/posts.json")
	if err != nil {
		t.Fatal(err)
	}
	var f posts
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	for _, c := range f.Cases {
		t.Run(c.Name, func(t *testing.T) {
			got := roundTrip(t, message(t, f, c.Kind, c.Input))
			if !reflect.DeepEqual(got, c.Post) {
				want, _ := json.Marshal(c.Post)
				have, _ := json.Marshal(got)
				t.Errorf("post is\n%s\nwant\n%s", have, want)
			}
		})
	}
}

func message(t *testing.T, f posts, kind string, input json.RawMessage) discord.Payload {
	t.Helper()
	read := func(into any) {
		if err := json.Unmarshal(input, into); err != nil {
			t.Fatal(err)
		}
	}
	switch kind {
	case "teaRoom":
		var room tearooms.Room
		read(&room)
		return discord.Payload{Embeds: []discord.Embed{tearooms.Embed(room, f.Site)}}
	case "affiliate":
		var profile affiliates.Profile
		read(&profile)
		return discord.Payload{Embeds: []discord.Embed{affiliates.Embed(profile, f.Site, f.Now)}}
	case "bookItem":
		var item bookclubs.Item
		read(&item)
		return discord.Payload{Embeds: []discord.Embed{bookclubs.ItemEmbed(item, "yaoi")}}
	case "announcement":
		var a announcements.Announcement
		read(&a)
		loc := schedule.Location(a.Timezone)
		var err error
		if a.StartAt, err = schedule.ResolveLocal(a.StartLocal, loc); err != nil {
			t.Fatal(err)
		}
		if a.EndAt, err = schedule.ResolveLocal(a.EndLocal, loc); err != nil {
			t.Fatal(err)
		}
		roleID := ""
		_, role, _ := announcements.ParseMention(a.Mention)
		for _, r := range f.Roles {
			if r.ID == role {
				roleID = r.RoleID
			}
		}
		return announcements.Message(a, roleID, f.Now)
	}
	t.Fatalf("no such kind: %q", kind)
	return discord.Payload{}
}

// roundTrip is the message as Discord gets it, less who it may ping, which the preview
// has no part in.
func roundTrip(t *testing.T, p discord.Payload) any {
	t.Helper()
	p.AllowedMentions = nil
	raw, err := json.Marshal(p)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}
