import { describe, it, expect, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import ImageLightbox from '@/components/common/ImageLightbox.vue'
import { axeFindings } from '@/__tests__/axe'

const mounted: VueWrapper[] = []

function open(): VueWrapper {
  const wrapper = mount(ImageLightbox, {
    props: { src: '/images/ema_plaques/a.png', alt: "Aria's plaque", label: "Aria's plaque" },
    slots: { default: '<p class="caption">Aria @ Gilgamesh</p>' },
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
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.attributes('aria-label')).toBe("Aria's plaque")
    expect(wrapper.get('img').attributes('src')).toBe('/images/ema_plaques/a.png')
    expect(wrapper.get('.caption').text()).toBe('Aria @ Gilgamesh')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('switches between fitting the window and its actual size', async () => {
    const wrapper = open()
    const zoom = wrapper.get('.image-lightbox__zoom')
    expect(zoom.attributes('aria-label')).toBe('Show the picture at its actual size')
    expect(wrapper.text()).toContain('Click the picture to see it at its actual size.')

    // A press of Enter on the focused picture: a click with no pointer position.
    await zoom.trigger('click', { detail: 0 })
    expect(wrapper.get('.image-lightbox__frame').classes()).toContain(
      'image-lightbox__frame--actual',
    )
    expect(zoom.attributes('aria-label')).toBe('Fit the picture to the window')
    expect(wrapper.text()).toContain('Click the picture to fit it to the window.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await zoom.trigger('click', { detail: 1, clientX: 10, clientY: 10 })
    expect(wrapper.get('.image-lightbox__frame').classes()).not.toContain(
      'image-lightbox__frame--actual',
    )
  })

  it('closes from its Close button and from Escape', async () => {
    const wrapper = open()
    const close = wrapper.findAll('button').find((b) => b.text() === 'Close')!
    await close.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(wrapper.emitted('close')).toHaveLength(2)
  })
})
