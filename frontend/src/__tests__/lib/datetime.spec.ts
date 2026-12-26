import { describe, it, expect } from 'vitest'
import {
  parseServerTimestamp,
  formatServerTimestamp,
  windowLabel,
  windowTiming,
} from '@/lib/datetime'

describe('parseServerTimestamp', () => {
  it('returns NaN for empty/invalid input', () => {
    expect(parseServerTimestamp('')).toBeNaN()
    expect(parseServerTimestamp(null)).toBeNaN()
    expect(parseServerTimestamp('nonsense')).toBeNaN()
  })

  it('treats a SQLite "YYYY-MM-DD HH:MM:SS" timestamp as UTC, not local', () => {
    // The zone-less space form must be read as UTC - same instant as the Z form.
    expect(parseServerTimestamp('2026-06-13 20:00:00')).toBe(Date.UTC(2026, 5, 13, 20, 0, 0))
  })

  it('treats a zone-less ISO timestamp as UTC', () => {
    expect(parseServerTimestamp('2026-06-13T20:00:00')).toBe(Date.UTC(2026, 5, 13, 20, 0, 0))
  })

  it('respects an explicit zone designator', () => {
    expect(parseServerTimestamp('2026-06-13T20:00:00Z')).toBe(Date.UTC(2026, 5, 13, 20, 0, 0))
    expect(parseServerTimestamp('2026-06-13T20:00:00+00:00')).toBe(Date.UTC(2026, 5, 13, 20, 0, 0))
  })
})

describe('formatServerTimestamp', () => {
  it('returns empty string for invalid input', () => {
    expect(formatServerTimestamp('')).toBe('')
    expect(formatServerTimestamp('nonsense')).toBe('')
  })

  it('formats a UTC timestamp as the local string for that instant', () => {
    const expected = new Date(Date.UTC(2026, 5, 13, 20, 0, 0)).toLocaleString()
    expect(formatServerTimestamp('2026-06-13 20:00:00')).toBe(expected)
  })
})

describe('an event window', () => {
  const now = Date.parse('2026-08-01T12:00:00Z')

  it('says where now sits against it', () => {
    expect(windowTiming('2026-08-01T13:00:00Z', null, now)).toBe('upcoming')
    expect(windowTiming(null, '2026-08-01T11:00:00Z', now)).toBe('ended')
    expect(windowTiming('2026-08-01T11:00:00Z', '2026-08-01T13:00:00Z', now)).toBe('')
    expect(windowTiming(null, null, now)).toBe('')
  })

  it('writes it in a line, or says it is always open', () => {
    expect(windowLabel(null, null)).toBe('Always open')
    expect(windowLabel('2026-08-01T11:00:00Z', null)).toMatch(/^From .*2026/)
    expect(windowLabel(null, '2026-08-01T11:00:00Z')).toMatch(/^Until .*2026/)
    const both = windowLabel('2026-08-01T11:00:00Z', '2026-08-03T11:30:00Z')
    expect(both.split(' - ')).toHaveLength(2)
    // To the minute: a window is never set to the second.
    expect(both).not.toMatch(/:\d\d:\d\d/)
  })
})
