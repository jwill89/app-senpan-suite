/**
 * Times kept as a zone's own clock reads them ("2027-03-20T19:00" in Asia/Tokyo), as an
 * announcement's are, and the moments the kit's date field works in. Apart from
 * `lib/datetime.ts`, which the public pages load, since only the admin has the date package.
 */
import { parseAbsolute, parseDateTime, toCalendarDateTime, toZoned } from '@internationalized/date'

/** The moment `local` is in `timeZone`, RFC 3339 in UTC; '' for none, or one it can't read. */
export function wallClockToUtc(local: string, timeZone: string): string {
  if (!local) {
    return ''
  }
  try {
    return toZoned(parseDateTime(local), timeZone).toAbsoluteString()
  } catch {
    return ''
  }
}

/** What `timeZone`'s clock reads at a moment, to the minute; '' for none. */
export function utcToWallClock(moment: string, timeZone: string): string {
  if (!moment) {
    return ''
  }
  try {
    return toCalendarDateTime(parseAbsolute(moment, timeZone)).toString().slice(0, 16)
  } catch {
    return ''
  }
}

/** A zone as a person reads it: "America/New York". */
export function zoneLabel(zone: string): string {
  return zone.replaceAll('_', ' ')
}
