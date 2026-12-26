/** Stamp rallies as the API answers them, for the specs, with fields overridden per test. */
import type { StampRally, StampRallyCard, StampRallyPrize, StampRallyStamp } from '@/api/client'

export function rallyStamp(over: Partial<StampRallyStamp> = {}): StampRallyStamp {
  return {
    id: 41,
    occupantId: null,
    stallName: '',
    affiliateId: null,
    affiliateName: '',
    image: '',
    password: 'moon',
    stampType: 'food',
    placement: { x: 5, y: 10, width: 16, height: 16, rotation: 0 },
    activeFrom: null,
    activeTo: null,
    paused: false,
    sortOrder: 0,
    ...over,
  }
}

export function rallyPrize(over: Partial<StampRallyPrize> = {}): StampRallyPrize {
  return {
    id: 88,
    name: 'Paper Lantern',
    image: '',
    placement: { x: 40, y: 60, width: 20, height: 20, rotation: 0 },
    sortOrder: 0,
    requiresAllStamps: false,
    ...over,
  }
}

/** A rally as its own page reads it, whole. */
export function stampRally(over: Partial<StampRally> = {}): StampRally {
  return {
    id: 1,
    title: 'Lantern Rally',
    cardImage: '',
    notStampedImage: '',
    placeholderSize: 0,
    redeemImage: '',
    availableFrom: null,
    availableTo: null,
    details: '',
    redeemInstructions: '',
    status: 'open',
    publicSignup: true,
    completionMode: 'counts',
    requiredFood: 1,
    requiredGame: 1,
    festivalMapId: null,
    festivalMapName: '',
    createdAt: '2026-07-01T00:00:00Z',
    stamps: [
      rallyStamp(),
      rallyStamp({ id: 42, affiliateName: 'Lunaria', password: 'fox', stampType: 'game' }),
    ],
    prizes: [rallyPrize()],
    cardCount: 2,
    completedCount: 1,
    stampCount: 2,
    activeStampCount: 2,
    ...over,
  }
}

export function rallyCard(over: Partial<StampRallyCard> = {}): StampRallyCard {
  return {
    id: 12,
    participantName: 'Tara Moon',
    world: 'Balmung',
    token: 'tara',
    collectedCount: 2,
    completed: true,
    completedAt: '2026-07-02T00:00:00Z',
    createdAt: '2026-07-01T00:00:00Z',
    ...over,
  }
}
