import { describe, it, expect, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import ImageLightbox from '@/components/common/ImageLightbox.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, byText, hasRole } from '@/__tests__/queries'

/** The picture's zoom button, named for what a press does next. */
const TO_ACTUAL = 'Show the picture at its actual size'
const TO_FIT = 'Fit the picture to the window'

const mounted: VueWrapper[] = []

function open(): VueWrapper {
  const wrapper = mount(ImageLightbox, {
    props: { src: '/images/ema_plaques/a.png', alt: "Aria's plaque", label: "Aria's plaque" },
    slots: { default: '<p>Aria @ Gilgamesh</p>' },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
})

describe('ImageLightbox', () => {
  it('shows the picture in a named dialog with what the caller puts beside it', async () => {
    const wrapper = open()
    const dialog = byRole(wrapper, 'dialog', { name: "Aria's plaque" })
    expect(byRole(dialog, 'img', { name: "Aria's plaque" }).attributes('src')).toBe(
      '/images/ema_plaques/a.png',
    )
    expect(byText(dialog, 'Aria @ Gilgamesh').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('switches between fitting the window and its actual size', async () => {
    const wrapper = open()
    // The picture is the button, named for the size a press switches to: the size it is
    // drawn at is the state, which the name and the hint say.
    const zoom = byRole(wrapper, 'button', { name: TO_ACTUAL })
    expect(byRole(zoom, 'img', { name: "Aria's plaque" }).exists()).toBe(true)
    expect(wrapper.text()).toContain('Click the picture to see it at its actual size.')

    // A press of Enter on the focused picture: a click with no pointer position.
    await zoom.trigger('click', { detail: 0 })
    expect(byRole(wrapper, 'button', { name: TO_FIT }).element).toBe(zoom.element)
    expect(hasRole(wrapper, 'button', { name: TO_ACTUAL })).toBe(false)
    expect(wrapper.text()).toContain('Click the picture to fit it to the window.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await zoom.trigger('click', { detail: 1, clientX: 10, clientY: 10 })
    expect(byRole(wrapper, 'button', { name: TO_ACTUAL }).element).toBe(zoom.element)
    expect(hasRole(wrapper, 'button', { name: TO_FIT })).toBe(false)
    expect(wrapper.text()).toContain('Click the picture to see it at its actual size.')
  })

  it('closes from its Close button and from Escape', async () => {
    const wrapper = open()
    await byRole(wrapper, 'button', { name: 'Close' }).trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(wrapper.emitted('close')).toHaveLength(2)
  })
})
