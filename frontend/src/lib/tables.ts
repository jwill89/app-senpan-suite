/** Columns the admin's tables share. */
import type { KitColumn } from '@jwill89/shared-components-vue'
import { momentLabel, parseServerTimestamp } from './datetime'

/**
 * A column of moments: read in the admin's own zone, sorted by when they were, and written
 * whole in a CSV. Its cell draws a MomentText, so a narrow column never cuts a time in half.
 */
export function momentColumn<T>(
  key: string,
  label: string,
  at: (row: T) => string | null,
): KitColumn<T> {
  return {
    key,
    label,
    sortable: true,
    text: (row) => momentLabel(at(row)),
    sortValue: (row) => parseServerTimestamp(at(row)),
    csv: (row) => at(row) ?? '',
  }
}

/** A row's buttons, last in every table: no heading to see, and nothing to search. */
export const ACTIONS = {
  key: 'actions',
  label: 'Actions',
  hideLabel: true,
  searchable: false,
  align: 'end',
} as const satisfies KitColumn<object>
