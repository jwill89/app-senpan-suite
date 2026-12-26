/**
 * Where an event stands, for the admin's lists and item pages: one answer for every
 * system whose items open, run between two dates and close (docs/admin-ui.md).
 */
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import type { KitBadgeTone } from '@jwill89/shared-components-vue'
import { windowTiming } from './datetime'

/** What the shared list and item page need of an item. */
export interface AdminRecord {
  id: number
  title: string
  /** `closed` once it is over; anything else is current. */
  status: string
  availableFrom?: string | null
  availableTo?: string | null
  /** Why the server takes nothing more for it: `full` once it holds all it takes. */
  refusal?: string
  /** When it was made, shown for a system whose items have no dates of their own. */
  createdAt?: string | null
}

export type Standing =
  | 'open'
  | 'scheduled'
  | 'passed'
  | 'closed'
  // A festival map's: only a published one is public.
  | 'in_progress'
  | 'published'
  // A form's: not opened yet, and open but holding all the responses it takes.
  | 'draft'
  | 'full'

/** A standing in words, with its color and icon. */
export interface StandingLook {
  label: string
  tone: KitBadgeTone
  icon: [IconPrefix, string]
}

export const STANDINGS: Readonly<Record<Standing, StandingLook>> = {
  open: { label: 'Open', tone: 'success', icon: ['fad', 'circle-check'] },
  scheduled: { label: 'Scheduled', tone: 'info', icon: ['fad', 'calendar-clock'] },
  passed: { label: 'Dates passed', tone: 'warning', icon: ['fad', 'calendar-circle-exclamation'] },
  closed: { label: 'Closed', tone: 'neutral', icon: ['fad', 'lock'] },
  in_progress: { label: 'In progress', tone: 'info', icon: ['fad', 'eye-slash'] },
  published: { label: 'Published', tone: 'success', icon: ['fad', 'eye'] },
  draft: { label: 'Draft', tone: 'info', icon: ['fad', 'pen-to-square'] },
  full: { label: 'Full', tone: 'warning', icon: ['fad', 'circle-check'] },
}

/** What an entrant is told of their own payment, by the state the server gives it. */
export const PAYMENTS: Readonly<Record<string, { label: string; tone: KitBadgeTone }>> = {
  paid: { label: 'Paid', tone: 'success' },
  partial: { label: 'Partly paid', tone: 'warning' },
  unpaid: { label: 'Not paid yet', tone: 'neutral' },
}

/** The statuses that say where an item stands by themselves, whatever its dates. */
const SETTLED: readonly string[] = ['closed', 'in_progress', 'published', 'draft']

/** Where an item stands: as its status says, else open against its dates and how full it is. */
export function standingOf(
  record: Pick<AdminRecord, 'status' | 'availableFrom' | 'availableTo' | 'refusal'>,
): Standing {
  if (SETTLED.includes(record.status)) {
    return record.status as Standing
  }
  const timing = windowTiming(record.availableFrom, record.availableTo)
  if (timing) {
    return timing === 'upcoming' ? 'scheduled' : 'passed'
  }
  return record.refusal === 'full' ? 'full' : 'open'
}
