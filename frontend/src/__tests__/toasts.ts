/**
 * The toasts a spec's code raised, read without a host on screen. Importing this empties the
 * list before each test, and takes back what the last one left waiting for a host.
 */
import { beforeEach } from 'vitest'
import { dismissAllToasts, onToast, type KitToast } from '@jwill89/shared-components-vue'

const raised: KitToast[] = []
onToast((toast) => raised.push(toast))

beforeEach(() => {
  dismissAllToasts()
  raised.length = 0
})

/** Every toast raised in this test, oldest first. */
export const toastsRaised = (): readonly KitToast[] => raised

/** The last toast raised in this test, or undefined when none was. */
export const lastToast = (): KitToast | undefined => raised.at(-1)
