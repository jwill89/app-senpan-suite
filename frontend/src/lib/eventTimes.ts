/** Checks on a form's stretches of time: a festival's days, a stall's hours. */
import type { EventTimeForm } from '@/types/api'

/** Whether a row says something but not when it starts, which the server would drop. */
export function startMissing(time: EventTimeForm): boolean {
  return !time.start && !!(time.label.trim() || time.end)
}

/** Whether a row ends no later than it starts. */
export function endsTooSoon(time: EventTimeForm): boolean {
  return !!time.start && !!time.end && Date.parse(time.end) <= Date.parse(time.start)
}

/** What is wrong with the rows; '' for nothing. A row left all empty is no problem. */
export function timesProblem(times: readonly EventTimeForm[]): string {
  if (times.some(startMissing)) {
    return 'Give each one a start, or remove it.'
  }
  return times.some(endsTooSoon) ? 'Each one has to end after it starts.' : ''
}
