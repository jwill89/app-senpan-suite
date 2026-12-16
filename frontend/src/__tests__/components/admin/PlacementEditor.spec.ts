import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import PlacementEditor, { type PlaceItem } from '@/components/admin/PlacementEditor.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, nameOf } from '@/__tests__/queries'

/**
 * The placement editors (stamp rally cards and, in their twin MapStallEditor,
 * festival pitches) must work without a mouse: a bare <div> carrying only
 * @pointerdown, with no role, no tabindex and no key handler, would leave the whole
 * editor unreachable from the keyboard.
 *
 * Dragging is inherently a pointer gesture and is not what these assert. SELECTING
 * is the part that must be reachable, because once an item is selected the form's
 * numeric position, size and rotation fields edit exactly the values a drag would -
 * so a keyboard user can place things precisely, just not by dragging.
 */
function items(): PlaceItem[] {
  return [
    {
      key: 's1',
      label: 'Flora Teahouse',
      image: '',
      placement: { x: 10, y: 10, width: 20, height: 20, rotation: 0 },
      kind: 'stamp',
    },
    {
      key: 'p1',
      label: 'Grand Prize',
      image: '',
      placement: { x: 50, y: 50, width: 20, height: 20, rotation: 0 },
      kind: 'prize',
    },
  ]
}

describe('PlacementEditor accessibility', () => {
  it('exposes each item as a focusable button with a distinguishing name', () => {
    const wrapper = mount(PlacementEditor, {
      props: { cardImage: '', items: items(), selectedKey: null },
    })
    // Each item is a button: the editor holds no other.
    const els = allByRole(wrapper, 'button')
    expect(els).toHaveLength(2)

    for (const el of els) {
      expect(el.attributes('tabindex')).toBe('0')
      expect(nameOf(el)).toBeTruthy()
    }
    // Named per item, so one row's control is distinguishable from the next when
    // tabbing or listing controls - not a repeated generic label.
    const labels = els.map(nameOf)
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels[0]).toContain('Flora Teahouse')
    expect(labels[1]).toContain('Grand Prize')
  })

  it('selects an item with Enter or Space', async () => {
    const wrapper = mount(PlacementEditor, {
      props: { cardImage: '', items: items(), selectedKey: null },
    })
    const els = allByRole(wrapper, 'button')

    await els[0]!.trigger('keydown.enter')
    await els[1]!.trigger('keydown.space')

    const selected = wrapper.emitted('select')
    expect(selected).toBeTruthy()
    expect(selected?.map((e) => e[0])).toEqual(['s1', 'p1'])
  })

  it('reports which item is selected', () => {
    const wrapper = mount(PlacementEditor, {
      props: { cardImage: '', items: items(), selectedKey: 'p1' },
    })
    const els = allByRole(wrapper, 'button')
    expect(els[0]!.attributes('aria-pressed')).toBe('false')
    expect(els[1]!.attributes('aria-pressed')).toBe('true')
  })

  it('has nothing axe flags, with an item selected', async () => {
    const wrapper = mount(PlacementEditor, {
      props: { cardImage: 'card.png', items: items(), selectedKey: 'p1' },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
