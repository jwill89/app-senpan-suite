/**
 * Gil lotteries as the API answers them, for the specs: a ticket lottery by default,
 * with fields overridden per test.
 */
import type {
  GilLottery,
  GilLotteryEntry,
  GilLotteryStanding,
  PublicGilLottery,
} from '@/api/client'

export function gilLottery(over: Partial<GilLottery> = {}): GilLottery {
  return {
    id: 4,
    title: 'Lantern Lottery',
    description: 'Win the pot.',
    signupInstructions: 'Trade the gil to **Tara**.',
    payImage: '',
    image: '',
    entryMode: 'ticket',
    seedGil: 100000,
    ticketPrice: 10000,
    maxTickets: 5,
    minGil: 0,
    maxGil: 0,
    winnerPercent: 60,
    housePercent: 40,
    availableFrom: null,
    availableTo: null,
    status: 'open',
    winnerEntryId: null,
    winnerName: null,
    festivalMapId: 7,
    festivalMapName: 'Obon Matsuri',
    occupantId: 11,
    stallName: 'Tea Bar',
    createdAt: '2026-07-01T00:00:00Z',
    pot: 150000,
    prize: 90000,
    houseCut: 60000,
    entryCount: 2,
    chances: 5,
    ...over,
  }
}

export function gilEntry(over: Partial<GilLotteryEntry> = {}): GilLotteryEntry {
  return {
    id: 8,
    lotteryId: 4,
    characterName: 'Tara Moon',
    world: 'Balmung',
    tickets: 3,
    paidTickets: 1,
    gil: 0,
    paidGil: 0,
    paidAmount: 10000,
    due: 20000,
    chances: 1,
    paymentState: 'partial',
    createdAt: '2026-08-01T12:00:00Z',
    ...over,
  }
}

export function publicGilLottery(over: Partial<PublicGilLottery> = {}): PublicGilLottery {
  return {
    id: 4,
    title: 'Lantern Lottery',
    description: 'Win the pot.',
    signupInstructions: 'Trade the gil to **Tara**.',
    payImage: '',
    image: '',
    entryMode: 'ticket',
    seedGil: 100000,
    ticketPrice: 10000,
    maxTickets: 5,
    minGil: 0,
    maxGil: 0,
    winnerPercent: 60,
    housePercent: 40,
    availableFrom: null,
    availableTo: null,
    status: 'open',
    running: true,
    festivalMapId: 7,
    festivalName: 'Obon Matsuri',
    festivalPath: 'obon',
    stallName: 'Tea Bar',
    pot: 150000,
    prize: 90000,
    chances: 5,
    winner: null,
    ...over,
  }
}

export function standing(over: Partial<GilLotteryStanding> = {}): GilLotteryStanding {
  return {
    characterName: 'Tara Moon',
    world: 'Balmung',
    tickets: 3,
    paidTickets: 1,
    gil: 0,
    paidGil: 0,
    due: 20000,
    chances: 1,
    paymentState: 'partial',
    ...over,
  }
}
