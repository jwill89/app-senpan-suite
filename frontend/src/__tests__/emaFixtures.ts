/**
 * Plaque boards and plaques as the public API answers them, for the specs: a board
 * whose second day is taking plaques now, with fields overridden per test.
 */
import type { FestivalEma, PublicEmaPlaque } from '@/api/client'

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
