import { describe, it, expect, afterEach } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import { axeFindings } from '@/__tests__/axe'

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
      h('button', { class: 'page-button' }, 'On the page'),
      outer.value
        ? h(ModalOverlay, { ariaLabel: 'Outer', onClose: () => (outer.value = false) }, () =>
            h('button', { class: 'open-inner', onClick: () => (inner.value = true) }, 'Ask'),
          )
        : null,
      inner.value
        ? h(ModalOverlay, { ariaLabel: 'Inner', onClose: () => (inner.value = false) }, () =>
            h('button', { class: 'inner-button' }, 'Sure?'),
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

/** The dialog focus is in. (jsdom lays nothing out, so it is the box itself.) */
function focusedDialog(): string | null | undefined {
  return document.activeElement?.closest('[role="dialog"]')?.getAttribute('aria-label')
}

function dialogs(): string[] {
  return [...document.querySelectorAll('[role="dialog"]')].map(
    (d) => d.getAttribute('aria-label') ?? '',
  )
}

describe('ModalOverlay', () => {
  it('closes on Escape and moves focus into itself', async () => {
    open()
    await nextTick()
    expect(dialogs()).toEqual(['Outer'])
    expect(focusedDialog()).toBe('Outer')
    // The page behind is out of reach. (jsdom keeps `inert` as a plain property.)
    const page = document.querySelector<HTMLElement>('.page-button')!
    expect(page.inert).toBe(true)
    expect(page.getAttribute('aria-hidden')).toBe('true')
    expect(await axeFindings(document.body)).toEqual([])
    escape()
    await nextTick()
    expect(dialogs()).toEqual([])
  })

  it('lets only the top dialog of a stack hear Escape', async () => {
    const wrapper = open()
    await nextTick()
    await wrapper.get('.open-inner').trigger('click')
    await nextTick()
    expect(dialogs()).toEqual(['Outer', 'Inner'])
    // The one beneath is out of reach while the other is open over it.
    const outer = document.querySelector('[aria-label="Outer"]')!.closest('.modal-overlay')!
    expect((outer as HTMLElement).inert).toBe(true)
    expect(focusedDialog()).toBe('Inner')
    // And it paints above, whichever comes first in the page.
    const inner = document.querySelector('[aria-label="Inner"]')!.closest('.modal-overlay')!
    expect((outer as HTMLElement).style.getPropertyValue('--modal-depth')).toBe('0')
    expect((inner as HTMLElement).style.getPropertyValue('--modal-depth')).toBe('1')

    escape()
    await nextTick()
    expect(dialogs()).toEqual(['Outer'])
    expect((outer as HTMLElement).inert).toBe(false)

    escape()
    await nextTick()
    expect(dialogs()).toEqual([])
  })
})
