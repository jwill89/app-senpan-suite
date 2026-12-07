/**
 * What the festival dashboard's Ema section and a plaque board's own page share:
 * sending a plaque or a request through the board's festival, taking a plaque's
 * review (or the artist going away) from the festival's live stream into the board
 * the visitor sees, and the plaque designer's Google Fonts list.
 */
import {
  api,
  unwrap,
  type EmaArtistPayload,
  type EmaPlaquePayload,
  type FestivalEma,
  type PublicEmaPlaque,
} from '@/api/client'
import { apiUpload } from '@/lib/api'

/** A toast to tell the visitor what happened to one of their plaques. */
export interface EmaPlaqueNotice {
  message: string
  type: 'success' | 'info'
}

/**
 * A plaque's new status, from the festival's stream: staff approved or rejected it, or
 * the artist finished or reopened a request. The event names the plaque and not whose
 * it is, so one that isn't among the visitor's own (or already shows that status) is
 * null. Theirs takes the status in place - a review changes nothing else the section
 * shows - with what to tell them.
 */
export function withEmaPlaqueStatus(
  ema: FestivalEma,
  payload: EmaPlaquePayload,
): { ema: FestivalEma; notice: EmaPlaqueNotice | null } | null {
  const mine = ema.plaques.find((p) => p.id === payload.id)
  if (!mine || mine.status === payload.status) {
    return null
  }
  const { status } = payload
  const plaques = ema.plaques.map((p) =>
    p.id === mine.id
      ? // The upload is shown back only while it waits; the server drops it after.
        { ...p, status, image: status === 'pending' || status === 'posting' ? p.image : '' }
      : p,
  )
  // One plaque a day, a rejected one not counting: the server's rule.
  const today = ema.currentWindowId
  const hasPlaqueThisWindow =
    today != null && plaques.some((p) => p.windowId === today && p.status !== 'rejected')

  const day = mine.windowLabel
  let notice: EmaPlaqueNotice | null = null
  if (status === 'posted') {
    notice = {
      message: `Your plaque for ${day} was approved and posted to Discord!`,
      type: 'success',
    }
  } else if (status === 'complete') {
    notice = { message: `${ema.artistName} finished your plaque for ${day}!`, type: 'success' }
  } else if (status === 'rejected') {
    const again =
      mine.windowId != null && mine.windowId === today ? ' Please design another one.' : ''
    notice = { message: `Your plaque for ${day} was not approved by staff.${again}`, type: 'info' }
  }
  return { ema: { ...ema, plaques, hasPlaqueThisWindow }, notice }
}

/**
 * The board's artist went away or came back, from the festival's stream; null when it
 * is another board's or the board already says so. The section shows the notice and
 * closes (or opens) the request option on its own; the server refuses a request while
 * the artist is away either way.
 */
export function withEmaArtistAway(ema: FestivalEma, payload: EmaArtistPayload): FestivalEma | null {
  if (ema.id !== payload.boardId || ema.artistAway === payload.away) {
    return null
  }
  return { ...ema, artistAway: payload.away }
}

/**
 * Sends a plaque designed on the site, under the visitor's name, to the board's
 * festival. It waits for staff to approve it, who then have the app post it to Discord.
 */
export async function sendEmaPlaque(
  ema: FestivalEma,
  png: Blob,
  name: string,
  world: string,
  turnstileToken: string,
): Promise<PublicEmaPlaque> {
  const form = new FormData()
  form.append('characterName', name)
  form.append('world', world)
  form.append('turnstileToken', turnstileToken)
  form.append('image', png, 'ema.png')
  return apiUpload<PublicEmaPlaque>(
    `festivals/${encodeURIComponent(ema.festivalPath)}/ema-plaques`,
    form,
  )
}

/** Asks the board's artist to make the visitor's plaque. */
export async function askEmaArtist(
  ema: FestivalEma,
  name: string,
  world: string,
  description: string,
  turnstileToken: string,
): Promise<PublicEmaPlaque> {
  return unwrap(
    api.POST('/festivals/{idOrSlug}/ema-requests', {
      params: { path: { idOrSlug: ema.festivalPath } },
      body: {
        characterName: name,
        world,
        description: description.trim(),
        turnstileToken: turnstileToken || undefined,
      },
    }),
  )
}

let fontFamilies: string[] | null = null

/**
 * The designer's Google Fonts families, read once a page load; empty without a server
 * key or when Google can't be reached, in which case the next opening asks again.
 */
export async function googleFontFamilies(): Promise<string[]> {
  if (fontFamilies?.length) {
    return fontFamilies
  }
  try {
    fontFamilies = (await unwrap(api.GET('/google-fonts'))).families
  } catch {
    fontFamilies = []
  }
  return fontFamilies
}
