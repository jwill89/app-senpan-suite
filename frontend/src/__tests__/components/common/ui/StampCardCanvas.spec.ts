import { describe, it, expect } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import StampCardCanvas, { type CanvasItem } from '@/components/common/ui/StampCardCanvas.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole } from '@/__tests__/queries'

/** A stamp slot and a much larger prize slot, the way a card lays them out. */
const items: CanvasItem[] = [
  {
    key: 's1',
    image: 'images/stamp.png',
    placement: { x: 10, y: 10, width: 10, height: 20, rotation: 0 },
  },
  {
    key: 's2',
    image: 'images/not-stamped.png',
    placement: { x: 30, y: 10, width: 12, height: 30, rotation: 15 },
    placeholder: true,
  },
  {
    key: 'p1',
    image: 'images/not-stamped.png',
    placement: { x: 50, y: 50, width: 40, height: 40, rotation: 0 },
    placeholder: true,
  },
]

/** Loads the card image as a picture `width` by `height`, as the browser would. */
async function load(wrapper: VueWrapper, width: number, height: number): Promise<void> {
  const img = byRole(wrapper, 'img', { name: 'Stamp card' })
  Object.defineProperty(img.element, 'naturalWidth', { value: width })
  Object.defineProperty(img.element, 'naturalHeight', { value: height })
  await img.trigger('load')
}

/**
 * A slot's placement, as drawn. A slot is a positioned piece of the card with only decorative
 * art in it (no role or name), so it is found by the canvas's own class.
 */
function itemStyle(wrapper: VueWrapper, index: number): CSSStyleDeclaration {
  return (wrapper.findAll('.stamp-card-canvas__item')[index]!.element as HTMLElement).style
}

describe('StampCardCanvas', () => {
  it('draws every placeholder the same size, fitted to the smallest slot', async () => {
    const wrapper = mount(StampCardCanvas, { props: { cardImage: 'images/card.png', items } })
    // Nothing to measure yet: the placeholders wait for the card.
    expect(itemStyle(wrapper, 1).display).toBe('none')
    expect(itemStyle(wrapper, 2).display).toBe('none')

    // A card twice as wide as it is tall: the stamp slot's 20% of its height is 10% of
    // its width, the smallest side of any slot.
    await load(wrapper, 1000, 500)
    for (const i of [1, 2]) {
      expect(itemStyle(wrapper, i).display).toBe('')
      expect(itemStyle(wrapper, i).width).toBe('10%')
      expect(itemStyle(wrapper, i).transform).toBe('translate(-50%, -50%)')
    }
    // Each centered on its own slot.
    expect([itemStyle(wrapper, 1).left, itemStyle(wrapper, 1).top]).toEqual(['36%', '25%'])
    expect([itemStyle(wrapper, 2).left, itemStyle(wrapper, 2).top]).toEqual(['70%', '70%'])
    // A collected stamp keeps its slot as placed.
    expect(itemStyle(wrapper, 0).width).toBe('10%')
    expect(itemStyle(wrapper, 0).height).toBe('20%')
    expect(itemStyle(wrapper, 0).left).toBe('10%')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("draws them at the rally's own size when it sets one", async () => {
    const wrapper = mount(StampCardCanvas, {
      props: { cardImage: 'images/card.png', items, placeholderSize: 16 },
    })
    expect(itemStyle(wrapper, 1).width).toBe('16%')
    await load(wrapper, 1000, 500)
    expect(itemStyle(wrapper, 2).width).toBe('16%')
  })

  it('measures against the plain 16:10 box when there is no card image', () => {
    const slots: CanvasItem[] = [
      { key: 'a', image: 'x.png', placement: { x: 0, y: 0, width: 30, height: 16, rotation: 0 } },
      { key: 'b', image: 'x.png', placement: { x: 50, y: 0, width: 20, height: 40, rotation: 0 } },
    ].map((i) => ({ ...i, placeholder: true }))
    const wrapper = mount(StampCardCanvas, { props: { cardImage: '', items: slots } })
    // 16% of the box's height is 10% of its width, narrower than either slot is wide.
    expect(itemStyle(wrapper, 0).width).toBe('10%')
    expect(itemStyle(wrapper, 1).width).toBe('10%')
  })
})
