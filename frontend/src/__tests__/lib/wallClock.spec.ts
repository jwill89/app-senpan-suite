import { describe, it, expect } from 'vitest'
import { utcToWallClock, wallClockToUtc, zoneLabel } from '@/lib/wallClock'

describe('wall-clock times', () => {
  it('finds the moment a zone’s clock reads a time, summer time or not', () => {
    expect(wallClockToUtc('2027-03-20T19:00', 'Asia/Tokyo')).toBe('2027-03-20T10:00:00.000Z')
    expect(wallClockToUtc('2027-01-20T19:00', 'America/New_York')).toBe('2027-01-21T00:00:00.000Z')
    expect(wallClockToUtc('2027-07-20T19:00', 'America/New_York')).toBe('2027-07-20T23:00:00.000Z')
  })

  it('reads a moment back on that clock, to the minute', () => {
    expect(utcToWallClock('2027-03-20T10:00:00Z', 'Asia/Tokyo')).toBe('2027-03-20T19:00')
    expect(utcToWallClock('2027-07-20T23:00:30Z', 'America/New_York')).toBe('2027-07-20T19:00')
  })

  it('has none for no time, a time it can’t read, or a zone nobody has', () => {
    expect(wallClockToUtc('', 'Asia/Tokyo')).toBe('')
    expect(wallClockToUtc('soon', 'Asia/Tokyo')).toBe('')
    expect(wallClockToUtc('2027-03-20T19:00', 'Mars/Olympus')).toBe('')
    expect(utcToWallClock('', 'Asia/Tokyo')).toBe('')
    expect(utcToWallClock('soon', 'Asia/Tokyo')).toBe('')
  })
})

describe('zoneLabel', () => {
  it('writes a zone’s name with spaces', () => {
    expect(zoneLabel('America/Argentina/Buenos_Aires')).toBe('America/Argentina/Buenos Aires')
  })
})
