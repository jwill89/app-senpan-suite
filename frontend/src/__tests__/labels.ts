import type { DOMWrapper, VueWrapper } from '@vue/test-utils'

/**
 * The form control a visible label names, found the way a person finds it: by the
 * label's text, then the control its `for` points at. Fails when no label has that
 * text or the label names nothing, so a spec also holds the label to its control.
 */
export function controlLabeled(
  wrapper: VueWrapper | DOMWrapper<Element>,
  text: string,
): Omit<DOMWrapper<Element>, 'exists'> {
  const label = wrapper.findAll('label').find((l) => l.text() === text)
  if (!label) {
    throw new Error(`No label reads "${text}"`)
  }
  const id = label.attributes('for')
  if (!id) {
    throw new Error(`The label "${text}" names no control`)
  }
  return wrapper.get(`#${CSS.escape(id)}`)
}
