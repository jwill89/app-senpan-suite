/**
 * What an admin form's Festival Map and Stall pickers (FestivalStallPicker) offer:
 * every festival an event can be filed under, and one festival's stalls. A closed
 * festival is still offered: an event is often written alongside its festival, and
 * dropping the link the moment the festival closed would quietly unpin it.
 *
 * Both answer empty rather than failing: without a page that reads the festivals,
 * or with none made, the event simply belongs to no festival.
 */
import { api, unwrap, type FestivalMap, type FestivalStallOccupant } from '@/api/client'

/** Every festival map. */
export async function loadFestivalMaps(): Promise<FestivalMap[]> {
  try {
    return (await unwrap(api.GET('/festival-maps'))).maps
  } catch {
    return []
  }
}

/** A festival's stalls - its pitches' occupants, flattened - or none for no festival. */
export async function loadFestivalStalls(mapId: number | null): Promise<FestivalStallOccupant[]> {
  if (!mapId) {
    return []
  }
  try {
    const { stalls } = await unwrap(
      api.GET('/festival-maps/{id}', { params: { path: { id: mapId } } }),
    )
    return stalls.flatMap((stall) => stall.occupants)
  } catch {
    return []
  }
}
