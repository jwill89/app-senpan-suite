/** Raffles as the API answers them, for the specs, with fields overridden per test. */
import type { Raffle, RaffleEntry } from '@/api/client'

export function raffle(over: Partial<Raffle> = {}): Raffle {
  return {
    id: 1,
    title: 'Tea Set Raffle',
    description: 'A set of six cups.',
    rules: '',
    signupInstructions: '',
    prizeImage: '',
    payImage: '',
    entryMode: 'single',
    costPerEntry: 10000,
    tierCosts: [],
    maxEntries: 5,
    availableFrom: null,
    availableTo: null,
    status: 'open',
    winnerEntryId: null,
    winnerName: null,
    paidTotal: 30000,
    festivalMapId: null,
    festivalMapName: null,
    occupantId: null,
    stallName: null,
    createdAt: '2026-07-01T00:00:00Z',
    ...over,
  } as Raffle
}

export function raffleEntry(over: Partial<RaffleEntry> = {}): RaffleEntry {
  return {
    id: 21,
    raffleId: 1,
    characterName: 'Tara Moon',
    world: 'Balmung',
    numEntries: 3,
    paidEntries: 1,
    amountWaived: 0,
    paid: false,
    paymentState: 'partial',
    createdAt: null,
    ...over,
  }
}
