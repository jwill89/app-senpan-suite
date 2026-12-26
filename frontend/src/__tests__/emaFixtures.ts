/**
 * Plaque boards and plaques as the API answers them, for the specs, with fields overridden
 * per test: the public ones (a board whose second day is taking plaques now) and the admin's.
 */
import type { EmaBoard, EmaPlaque, FestivalEma, PublicEmaPlaque } from '@/api/client'

/** A board as staff read it, with one day. */
export function staffBoard(over: Partial<EmaBoard> = {}): EmaBoard {
  return {
    id: 4,
    festivalMapId: 7,
    festivalMapName: 'Obon',
    title: 'Wishes',
    templateImage: 'images/ema/t.png',
    instructions: '',
    discordLink: '',
    allowSelf: true,
    allowSite: true,
    allowArtist: true,
    artistAway: false,
    artistName: 'Tara',
    status: 'open',
    occupantId: null,
    stallName: '',
    createdAt: '2026-07-01T00:00:00Z',
    pendingCount: 0,
    requestedCount: 0,
    windows: [staffDay()],
    ...over,
  }
}

/** One of its days. */
export function staffDay(
  over: Partial<EmaBoard['windows'][number]> = {},
): EmaBoard['windows'][number] {
  return {
    id: 9,
    label: 'Day 1',
    startAt: '2026-08-01T18:00:00Z',
    endAt: '2026-08-02T04:00:00Z',
    webhookUrl: 'https://discord.com/api/webhooks/1/x',
    artistLimit: 5,
    artistCount: 2,
    sortOrder: 0,
    ...over,
  }
}

/** A plaque as staff read it: one designed on the site, waiting for review. */
export function staffPlaque(over: Partial<EmaPlaque> = {}): EmaPlaque {
  return {
    id: 11,
    boardId: 4,
    windowId: 9,
    windowLabel: 'Day 1',
    kind: 'site',
    characterName: 'Aria',
    world: 'Gilgamesh',
    description: '',
    image: 'images/ema_plaques/4-x.png',
    status: 'pending',
    reviewedBy: '',
    reviewedAt: null,
    createdAt: '2026-08-01T18:30:00Z',
    festivalMapName: 'Obon',
    ...over,
  }
}

export function emaPlaque(over: Partial<PublicEmaPlaque> = {}): PublicEmaPlaque {
  return {
    id: 1,
    windowId: 2,
    windowLabel: 'Day 2',
    kind: 'site',
    status: 'pending',
    description: '',
    image: '',
    createdAt: '2026-11-29T18:00:00Z',
    ...over,
  }
}

export function festivalEma(over: Partial<FestivalEma> = {}): FestivalEma {
  return {
    id: 1,
    festivalMapId: 7,
    festivalName: 'Obon',
    festivalPath: 'obon',
    title: 'Wishing Wall',
    templateImage: 'images/ema/template.png',
    instructions: '',
    discordLink: '',
    allowSelf: false,
    allowSite: true,
    allowArtist: true,
    artistAway: false,
    artistName: 'Tara',
    windows: [
      {
        id: 1,
        label: 'Day 1',
        startAt: '2026-11-28T00:00:00Z',
        endAt: '2026-11-28T23:00:00Z',
        isOpen: false,
        artistLimit: 0,
        artistLeft: 0,
      },
      {
        id: 2,
        label: 'Day 2',
        startAt: '2026-11-29T00:00:00Z',
        endAt: '2026-11-29T23:00:00Z',
        isOpen: true,
        artistLimit: 0,
        artistLeft: 0,
      },
    ],
    currentWindowId: 2,
    hasPlaqueThisWindow: false,
    plaques: [],
    ...over,
  }
}
