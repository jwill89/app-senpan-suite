import { describe, it, expect, afterEach } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { DOMWrapper, mount, type VueWrapper } from '@vue/test-utils'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, byText, hasRole } from '@/__tests__/queries'

const mounted: VueWrapper[] = []

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.innerHTML = ''
})

function escape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

/**
 * A page with a dialog that opens a second one over itself, the way a ui.confirm()
 * opens over an edit dialog. Each closes itself on its `close`.
 */
const Page = defineComponent({
  setup() {
    const outer = ref(true)
    const inner = ref(false)
    return () => [
      h('button', 'On the page'),
      outer.value
        ? h(ModalOverlay, { ariaLabel: 'Outer', onClose: () => (outer.value = false) }, () =>
            h('button', { onClick: () => (inner.value = true) }, 'Ask'),
          )
        : null,
      inner.value
        ? h(ModalOverlay, { ariaLabel: 'Inner', onClose: () => (inner.value = false) }, () =>
            h('button', 'Sure?'),
          )
        : null,
    ]
  },
})

function open(): VueWrapper {
  const wrapper = mount(Page, { attachTo: document.body })
  mounted.push(wrapper)
  return wrapper
}

/** The whole page, as a screen reader reaches it. */
function page(): DOMWrapper<Element> {
  return new DOMWrapper(document.body)
}

/**
 * A dialog's name, read from what names it (`aria-label`, or the title `aria-labelledby`
 * points at), since a screen reader computes no name for one hidden beneath another.
 */
function dialogName(dialog: DOMWrapper<Element>): string {
  const label = dialog.attributes('aria-label')
  if (label) {
    return label
  }
  const ids = dialog.attributes('aria-labelledby')?.split(/\s+/) ?? []
  return ids.map((id) => document.getElementById(id)?.textContent.trim() ?? '').join(' ')
}

/** The open dialogs, in the page's order, those beneath another included. */
function openDialogs(): DOMWrapper<Element>[] {
  return allByRole(page(), 'dialog', { hidden: true })
}

/** A dialog by name, whether or not assistive technology can reach it right now. */
function dialog(name: string): DOMWrapper<Element> {
  const found = openDialogs().find((d) => dialogName(d) === name)
  if (!found) {
    throw new Error(`No dialog named ${name}`)
  }
  return found
}

/** The dialog focus is in. (jsdom lays nothing out, so it is the box itself.) */
function focusedDialog(): string | undefined {
  return openDialogs()
    .filter((d) => d.element.contains(document.activeElement))
    .map(dialogName)
    .at(-1)
}

/** The open dialogs' names, in the page's order. */
function dialogs(): string[] {
  return openDialogs().map(dialogName)
}

/**
 * Whether an element is out of reach: it, or something around it, is inert. (jsdom keeps
 * `inert` as a plain property, so it is read from each element in turn.)
 */
function isInert(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if ((node as HTMLElement).inert) {
      return true
    }
  }
  return false
}

/**
 * The depth a dialog paints at: the `--modal-depth` its overlay carries. How the dialogs
 * stack is for the eye alone, with no ARIA state to read.
 */
function depthOf(element: Element): string {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const depth = (node as HTMLElement).style.getPropertyValue('--modal-depth')
    if (depth) {
      return depth
    }
  }
  return ''
}

describe('ModalOverlay', () => {
  it('closes on Escape and moves focus into itself', async () => {
    open()
    await nextTick()
    expect(dialogs()).toEqual(['Outer'])
    expect(focusedDialog()).toBe('Outer')
    // The page behind is out of reach.
    const behind = byText(page(), 'On the page')
    expect(isInert(behind.element)).toBe(true)
    expect(hasRole(page(), 'button', { name: 'On the page' })).toBe(false)
    expect(await axeFindings(document.body)).toEqual([])
    escape()
    await nextTick()
    expect(dialogs()).toEqual([])
  })

  it('lets only the top dialog of a stack hear Escape', async () => {
    open()
    await nextTick()
    await byRole(page(), 'button', { name: 'Ask' }).trigger('click')
    await nextTick()
    expect(dialogs()).toEqual(['Outer', 'Inner'])
    // The one beneath is out of reach while the other is open over it.
    const outer = dialog('Outer')
    expect(isInert(outer.element)).toBe(true)
    expect(hasRole(page(), 'dialog', { name: 'Outer' })).toBe(false)
    expect(focusedDialog()).toBe('Inner')
    // And it paints above, whichever comes first in the page.
    expect(depthOf(outer.element)).toBe('0')
    expect(depthOf(dialog('Inner').element)).toBe('1')

    escape()
    await nextTick()
    expect(dialogs()).toEqual(['Outer'])
    expect(isInert(outer.element)).toBe(false)

    escape()
    await nextTick()
    expect(dialogs()).toEqual([])
  })
})
