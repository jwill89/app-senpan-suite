import { flushPromises, type DOMWrapper } from '@vue/test-utils'

/**
 * Working the component kit's controls as a person does, where a plain `setValue` or `click`
 * isn't one: a number is taken as its box is left, and a select opens a list of its own.
 */

/** Types a number into a kit number field and leaves it. */
export async function typeNumber(box: DOMWrapper<Element>, text: string): Promise<void> {
  await box.setValue(text)
  await box.trigger('blur')
}

/** Opens a kit select by key and picks the option reading `label`; the list is the page's own. */
export async function choose(select: DOMWrapper<Element>, label: string): Promise<void> {
  await select.trigger('keydown', { key: 'Enter' })
  await flushPromises()
  const option = optionsShown().find((element) => element.textContent.trim() === label)
  if (!option) {
    throw new Error(`No option reads "${label}"`)
  }
  option.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  // The page is hidden from screen readers until the list has gone.
  await flushPromises()
}

/** Types a date (`2026-12-24`) into a kit date field, a part at a time, as its keys are pressed. */
export async function typeDate(field: DOMWrapper<Element>, date: string): Promise<void> {
  const [year, month, day] = date.split('-')
  for (const [part, digits] of Object.entries({ day, month, year })) {
    for (const key of digits ?? '') {
      await field.get(`[data-reka-date-field-segment="${part}"]`).trigger('keydown', { key })
    }
  }
}

/** The options of the list that is open. */
export function optionsShown(): Element[] {
  return [...document.querySelectorAll('[role="option"]')]
}
