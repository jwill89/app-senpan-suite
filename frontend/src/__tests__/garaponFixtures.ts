/** Garapons as the API answers them, for the specs, with fields overridden per test. */
import type { Garapon, GaraponDraw, GaraponPlayer } from '@/api/client'

export function garapon(over: Partial<Garapon> = {}): Garapon {
  return {
    id: 1,
    title: 'Obon Garapon',
    details: '',
    grandPrizeImage: '',
    status: 'open',
    stampRallyId: null,
    stampRallyTitle: '',
    defaultDraws: 3,
    createdAt: '2026-07-01T00:00:00Z',
    prizes: [
      { id: 1, name: 'Golden Teapot', ballColor: '#e5b53f', rate: 1, isGrand: true, sortOrder: 0 },
      { id: 2, name: 'Tea Tin', ballColor: '#b5403a', rate: 3, isGrand: false, sortOrder: 1 },
    ],
    playerCount: 2,
    drawCount: 1,
    ...over,
  }
}

export function garaponPlayer(over: Partial<GaraponPlayer> = {}): GaraponPlayer {
  return {
    id: 31,
    garaponId: 1,
    playerName: 'Tara Moon',
    world: 'Balmung',
    token: 'tara',
    stampCardToken: '',
    maxDraws: 3,
    drawsUsed: 1,
    createdAt: '2026-07-01T00:00:00Z',
    ...over,
  }
}

export function garaponDraw(over: Partial<GaraponDraw> = {}): GaraponDraw {
  return {
    id: 51,
    garaponId: 1,
    playerId: 31,
    playerName: 'Tara Moon',
    prizeId: 2,
    prizeName: 'Tea Tin',
    ballColor: '#b5403a',
    drawnAt: '2026-07-02T00:00:00Z',
    ...over,
  }
}
