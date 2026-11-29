package server_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

// A stall set to hide its affiliate keeps the setting through a save, and the public
// map sends it without its affiliate, so the plan and the panel name it by its title.
func TestFestivalMap_HideAffiliateNamesTheStallByItsTitle(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)

	affID := env.createAffiliate(t, "Senpan Tea House")
	var made map[string]any
	decodeInto(t, env.postJSON(t, "/api/v1/festival-maps", mapBody("Obon Matsuri", map[string]any{
		"stalls": []map[string]any{
			pitch("rect", 10, 10, 12, 8, occupant("Front Desk", "other", map[string]any{
				"affiliateId": affID, "hideAffiliate": true,
			})),
			pitch("rect", 60, 10, 12, 8, occupant("Tea Bar", "food", map[string]any{"affiliateId": affID})),
		},
	})), http.StatusCreated, &made)
	id := int(made["id"].(float64))

	stalls := stallsOf(env.mapDetail(t, id))
	desk, bar := firstOccupant(stalls[0]), firstOccupant(stalls[1])
	if desk["hideAffiliate"] != true || bar["hideAffiliate"] != false {
		t.Fatalf("hideAffiliate = %v, %v; want true, false", desk["hideAffiliate"], bar["hideAffiliate"])
	}
	// Staff still see who runs it.
	if desk["affiliateName"] != "Senpan Tea House" {
		t.Errorf("staff affiliateName = %v; want the affiliate", desk["affiliateName"])
	}

	// An ordinary edit keeps it.
	decodeInto(t, env.roundTrip(t, id, "Obon is here!"), http.StatusOK, nil)
	if got := firstOccupant(stallsOf(env.mapDetail(t, id))[0])["hideAffiliate"]; got != true {
		t.Errorf("hideAffiliate after a round trip = %v; want true", got)
	}

	env.publishMap(t, id)
	public := decodeBody(t, env.get(t, fmt.Sprintf("/api/v1/festival-maps/public/%d", id)))
	pstalls := public["stalls"].([]any)
	if a := firstOccupant(pstalls[0])["affiliate"]; a != nil {
		t.Errorf("public affiliate of a stall that hides it = %v; want null", a)
	}
	if a, _ := firstOccupant(pstalls[1])["affiliate"].(map[string]any); a == nil || a["name"] != "Senpan Tea House" {
		t.Errorf("public affiliate of a stall that shows it = %v; want the affiliate", a)
	}
	if got := firstOccupant(pstalls[0])["title"]; got != "Front Desk" {
		t.Errorf("public title = %v; want Front Desk", got)
	}
}

// With its affiliate hidden the title is all that names a stall, so it needs one.
func TestFestivalMap_HideAffiliateNeedsATitle(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)

	affID := env.createAffiliate(t, "Senpan Tea House")
	resp := env.postJSON(t, "/api/v1/festival-maps", mapBody("Obon Matsuri", map[string]any{
		"stalls": []map[string]any{
			pitch("rect", 10, 10, 12, 8, occupant("  ", "other", map[string]any{"affiliateId": affID, "hideAffiliate": true})),
		},
	}))
	if resp.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d; want 422", resp.StatusCode)
	}
	if body := problemOf(t, resp); !strings.Contains(fmt.Sprint(body["errors"]), "body.stalls[0].occupants[0].title") {
		t.Errorf("problem = %v; want it to name the occupant's title", body)
	}
}
