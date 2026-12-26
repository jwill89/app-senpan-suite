/**
 * Times stored as moments in UTC ("2026-06-13T20:00:00Z"), read and written on the viewer's own
 * clock. An announcement's, kept on the clock of the zone it names, are `lib/wallClock.ts`'s.
 */

/**
 * Parses a backend timestamp into epoch milliseconds.
 *
 * Handles the space-separated "YYYY-MM-DD HH:MM:SS" form (UTC, no zone) as well
 * as ISO-8601 strings. A zone-less value is always treated as UTC, never local -
 * `new Date("YYYY-MM-DD HH:MM:SS")` would otherwise interpret it as local time and
 * shift it by the viewer's offset.
 * Returns NaN for empty/invalid input.
 */
export function parseServerTimestamp(ts: string | null | undefined): number {
  if (!ts) {
    return NaN
  }
  // Already carries a zone designator (Z or ±HH:MM) -> parse as-is.
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(ts)) {
    return new Date(ts).getTime()
  }
  // Otherwise treat as UTC: normalize the space form to ISO and append Z.
  return new Date(ts.replace(' ', 'T') + 'Z').getTime()
}

/**
 * Formats a backend (UTC) timestamp as a localized date+time string in the
 * viewer's timezone. Returns '' for empty/invalid input.
 */
export function formatServerTimestamp(ts: string | null | undefined): string {
  const ms = parseServerTimestamp(ts)
  return Number.isFinite(ms) ? new Date(ms).toLocaleString() : ''
}

/**
 * Where now sits against an event's window (raffles, gil lotteries, gpose booths): 'upcoming'
 * before it opens, 'ended' once it has passed, '' inside it. An end left out means
 * no end, and a start left out always.
 */
export function windowTiming(
  from: string | null | undefined,
  to: string | null | undefined,
  now = Date.now(),
): 'upcoming' | 'ended' | '' {
  const start = parseServerTimestamp(from)
  if (!Number.isNaN(start) && start > now) {
    return 'upcoming'
  }
  const end = parseServerTimestamp(to)
  if (!Number.isNaN(end) && end <= now) {
    return 'ended'
  }
  return ''
}

/** A moment in the viewer's zone, to the minute: "Feb 1, 2027, 12:00 PM"; '' for none. */
export function momentLabel(ts: string | null | undefined): string {
  const ms = parseServerTimestamp(ts)
  return Number.isFinite(ms)
    ? new Date(ms).toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''
}

/** The day alone, for a table where the hour says nothing: "Feb 1, 2027"; '' for none. */
export function dayLabel(ts: string | null | undefined): string {
  const ms = parseServerTimestamp(ts)
  return Number.isFinite(ms)
    ? new Date(ms).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : ''
}

/**
 * An event's window in a line, for a table: "Feb 1, 2027, 12:00 PM - Feb 14, ...", "From" or
 * "Until" where it has one end alone, or "Always open".
 */
export function windowLabel(
  from: string | null | undefined,
  to: string | null | undefined,
): string {
  const start = momentLabel(from)
  const end = momentLabel(to)
  if (start && end) {
    return `${start} - ${end}`
  }
  if (start) {
    return `From ${start}`
  }
  return end ? `Until ${end}` : 'Always open'
}
