/**
 * The types that are intentionally frontend-only: the admin *form* models and a
 * couple of UI enums/constants. The operations and the live events take their types
 * from the generated API schema (`@/api/client`, `@/lib/feed`).
 */
import type { Placement } from '@/api/client'

// -- Form models (frontend-only) ----------------------------------------------

/**
 * Recurrence builder kinds for the schedule UI.
 *   '' = unscheduled (manual only); 'once'|'daily'|'weekly'|'monthly' as labeled.
 */
export type ScheduleKind = '' | 'once' | 'daily' | 'weekly' | 'monthly'

/**
 * Discord timestamp style letter, used to render an announcement's start/end
 * times as `<t:unix:STYLE>` tokens so each viewer sees their own zone.
 */
export type DiscordTimeFormat = 't' | 'T' | 'd' | 'D' | 'f' | 'F' | 'R'

/**
 * Selectable Discord timestamp styles (value + human label) shown in the form's
 * "Time format" picker, in a sensible reading order. The example text mirrors
 * how Discord renders each style. Keep in sync with the backend's
 * `validTimeFormats` (internal/discord).
 */
export const DISCORD_TIME_FORMATS: { value: DiscordTimeFormat; label: string }[] = [
  { value: 'f', label: 'Short date & time - June 13, 2026 7:00 PM' },
  { value: 'F', label: 'Long date & time - Saturday, June 13, 2026 7:00 PM' },
  { value: 't', label: 'Short time - 7:00 PM' },
  { value: 'T', label: 'Long time - 7:00:00 PM' },
  { value: 'd', label: 'Short date - 06/13/2026' },
  { value: 'D', label: 'Long date - June 13, 2026' },
  { value: 'R', label: 'Relative - in 3 days' },
]

/**
 * How a raffle prices entries, and whether it takes sign-ups here at all.
 * Mirrors the server's `raffles.Mode*` constants.
 *   'details' - published for reference; players sign up somewhere else.
 *   'single'  - every ticket costs `costPerEntry`.
 *   'custom'  - the Nth ticket costs `tierCosts[N-1]`.
 */
export type RaffleMode = 'details' | 'single' | 'custom'

/** Raffle entry modes with their admin-facing labels, in picker order. */
export const RAFFLE_MODES: { value: RaffleMode; label: string; help: string }[] = [
  {
    value: 'details',
    label: 'Details Only',
    help: 'Show the raffle without a sign-up form - players follow the sign-up instructions to enter elsewhere.',
  },
  {
    value: 'single',
    label: 'Single Cost per Entry',
    help: 'Every entry costs the same.',
  },
  {
    value: 'custom',
    label: 'Custom Cost per Entry',
    help: 'Each entry has its own price, and the number of prices sets the per-player limit.',
  },
]

/**
 * How a gil lottery takes entries. Mirrors the server's `gillottery.Mode*` constants.
 *   'ticket' - tickets at a set price, one chance each.
 *   'single' - one entry per person of any gil between a minimum and a maximum,
 *              every entry one chance.
 */
export type GilLotteryMode = 'ticket' | 'single'

/** Gil lottery entry modes with their admin-facing labels, in picker order. */
export const GIL_LOTTERY_MODES: { value: GilLotteryMode; label: string; help: string }[] = [
  {
    value: 'ticket',
    label: 'Ticket Entry',
    help: 'Each ticket has a set price and is one chance in the draw; the price of every ticket goes into the pot.',
  },
  {
    value: 'single',
    label: 'Single Entry',
    help: 'Each person enters once, adding any amount between the minimum and the maximum to the pot; every entry is one chance, whatever it added.',
  },
]

// Form models for the admin garapon create/edit form. A prize row carries a name,
// ball color (hex), an appearance-rate weight, and whether it's the grand prize.
export interface GaraponPrizeForm {
  name: string
  ballColor: string
  rate: number
  isGrand: boolean
  /** Client-only stable key for the prize repeater (see lib/uid.ts); stripped
   *  from the payload before it's sent to the server. */
  _uid?: number
}
export interface GaraponForm {
  id: number
  title: string
  details: string
  grandPrizeImage: string
  /** Optional link to an open Stamp Rally (null = not linked). */
  stampRallyId: number | null
  /** Draws a link carries when nobody picks a number (public sign-up, or a blank admin field). */
  defaultDraws: number
  prizes: GaraponPrizeForm[]
}

/** A stamp rally stall's kind. An unset type reads as a food stamp. */
export type StampType = 'food' | 'game'
/** What finishing a stamp card takes - the whole card, or a count of each type. */
export type RallyCompletionMode = 'all' | 'counts'

// Form models for the admin stamp-rally editor. Placement is the same %-based box as
// the model. A stamp's affiliateId is null for the "Senpan Tea House" default.
export interface StampRallyStampForm {
  id: number
  /** Festival Map pitch OCCUPANT this stamp belongs to; null when unlinked. */
  occupantId: number | null
  affiliateId: number | null
  image: string
  password: string
  stampType: StampType
  placement: Placement
  activeFrom: string
  activeTo: string
  paused: boolean
}
/** A save replaces a rally's prizes whole, so the form's carry no id and the API takes none. */
export interface StampRallyPrizeForm {
  name: string
  image: string
  placement: Placement
  /** Shown only on a card holding every stamp, even one complete on its counts. */
  requiresAllStamps: boolean
}
export interface StampRallyForm {
  id: number
  title: string
  cardImage: string
  notStampedImage: string
  /** The side every not-stamped placeholder is drawn at, % of the card's width; 0 = fit the smallest slot. */
  placeholderSize: number
  availableFrom: string
  availableTo: string
  details: string
  redeemInstructions: string
  redeemImage: string
  /** Opt-in that lists the rally publicly and lets participants issue themselves a card. */
  publicSignup: boolean
  /** 'all' = collect the whole card; 'counts' = requiredFood + requiredGame. */
  completionMode: RallyCompletionMode
  requiredFood: number
  requiredGame: number
  /** Optional Festival Map link; when set, each stamp names one of its stalls. */
  festivalMapId: number | null
  stamps: StampRallyStampForm[]
  prizes: StampRallyPrizeForm[]
}

// -- Festival Map -------------------------------------------------------------

/** A festival map's publish state. Only `published` maps reach the public pages. */
export type FestivalMapStatus = 'in_progress' | 'published' | 'closed'
/** How a stall is drawn on the map. */
export type StallShape = 'circle' | 'rect'
/** What a stall offers - seeds its default shape/color and its stamp's type. */
export type StallType = 'game' | 'food' | 'both' | 'other'

/**
 * One datetime range on the festival-map form. The wire format is UTC RFC-3339
 * (the API's EventTime); the form holds the admin's local `datetime-local` strings
 * and converts on save, exactly like the rally availability window.
 */
export interface EventTimeForm {
  label: string
  start: string
  end: string
  /** Client-only stable key for the repeater (see lib/uid.ts); never sent. */
  _uid?: number
}

// Form models for the admin festival-map editor.
//
// A stall on the plan is a PITCH - where it sits and how it is drawn - holding one
// or more OCCUPANTS, the businesses standing in it. Most pitches keep the same
// occupant all festival; a booth that changes hands between days has one per day,
// each with its own affiliate, offering and times.
export interface FestivalStallOccupantForm {
  id: number
  /** null = the venue's own booth (Senpan Tea House). */
  affiliateId: number | null
  /** Optional: the map labels a pitch by its AFFILIATE, not by this. */
  title: string
  description: string
  /** This occupant's own event page ('' = none; no fallback to the affiliate's). */
  eventCarrd: string
  stallType: StallType
  /** Caption shown under the title when `stallType` is 'other' ('' = none). */
  typeLabel: string
  /** When this occupant is here ([] = the whole festival). */
  times: EventTimeForm[]
  /**
   * Leave the affiliate off the public map: the plan and the stall's panel name it
   * by its title alone, which it then needs.
   */
  hideAffiliate: boolean
  /** Client-only stable key for the occupant list; never sent. */
  _uid?: number
}
export interface FestivalStallForm {
  id: number
  shape: StallShape
  /** '#rrggbb', or '' to follow the first occupant's stall-type default color. */
  color: string
  /** Halo drawn when a visitor selects this pitch ('' = the app highlight). */
  selectionColor: string
  /** Color of this pitch's label ('' = white). */
  textColor: string
  placement: Placement
  occupants: FestivalStallOccupantForm[]
  /** Client-only stable key for the pitch list; never sent. */
  _uid?: number
}
export interface FestivalMapForm {
  id: number
  title: string
  /** Optional shortcode, e.g. 'obon-2026' ('' = the map is linked by id only). */
  slug: string
  description: string
  mapImage: string
  times: EventTimeForm[]
  stalls: FestivalStallForm[]
}

/**
 * One plaque window in the Ema board form. `startAt`/`endAt` hold the LOCAL
 * wall-clock value an `<input type="datetime-local">` expects; the store converts
 * them to and from UTC. `artistLimit` 0 means no limit; `artistCount` is the
 * requests the saved window already holds, shown beside it and never sent. `_uid`
 * is a client-only stable key for the repeater.
 */
export interface EmaWindowForm {
  id: number
  label: string
  startAt: string
  endAt: string
  webhookUrl: string
  artistLimit: number
  artistCount?: number
  _uid?: number
}

/** The Ema board form (create when `id` is 0). */
export interface EmaBoardForm {
  id: number
  festivalMapId: number | null
  /** The stall on the festival's plan the board is pinned to (null = none). */
  occupantId: number | null
  title: string
  templateImage: string
  instructions: string
  discordLink: string
  allowSelf: boolean
  allowSite: boolean
  allowArtist: boolean
  artistName: string
  windows: EmaWindowForm[]
}
