/** Gpose booths and sign-ups as the API answers them, for the specs, with fields overridden per test. */
import type { GposeBooth, GposeSignup } from '@/api/client'

export function gposeBooth(over: Partial<GposeBooth> = {}): GposeBooth {
  return {
    id: 3,
    title: 'Lantern Gpose',
    description: '',
    mode: 'basic',
    gposerName: 'Yao Shi',
    gposerAway: false,
    turnDetails: '',
    webhookUrl: '',
    maxSignups: 5,
    maxWaitlist: 0,
    perPerson: 1,
    slotStep: 15,
    availableFrom: null,
    availableTo: null,
    status: 'open',
    festivalMapId: null,
    festivalMapName: '',
    occupantId: null,
    stallName: '',
    createdAt: '2026-07-01T00:00:00Z',
    types: [{ typeId: 1, name: 'Solo', price: 0, minutes: 0 }],
    windows: [],
    examples: [],
    bookedCount: 2,
    waitlistCount: 0,
    waitingCount: 0,
    coverImage: '',
    ...over,
  }
}

export function gposeSignup(over: Partial<GposeSignup> = {}): GposeSignup {
  return {
    id: 8,
    boothId: 3,
    typeId: 1,
    typeName: 'Solo',
    price: 0,
    minutes: 0,
    characterName: 'Aya',
    world: 'Gilgamesh',
    waitlisted: false,
    placeKept: false,
    position: 1,
    slotStart: null,
    slotEnd: null,
    status: 'waiting',
    paid: false,
    calledAt: null,
    createdAt: '2026-08-01T12:00:00Z',
    assignableStarts: [],
    photoUrl: '',
    photoExpiresAt: null,
    photoPosted: false,
    ...over,
  }
}
