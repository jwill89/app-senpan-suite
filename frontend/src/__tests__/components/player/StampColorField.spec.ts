import { describe, expect, it } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import StampColorField from '@/components/player/StampColorField.vue'
import { STAMP_COLORS } from '@/lib/constants'
import { toHexColor } from '@/lib/color'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, nameOf } from '@/__tests__/queries'

const page = () => new DOMWrapper(document.body)

const mountField = (props: Record<string, unknown> = {}) =>
  mount(StampColorField, {
    props: { color: 'rgba(229,49,112,0.55)', label: 'Stamp color', ...props },
    attachTo: document.body,
  })

describe('StampColorField', () => {
  it('offers each of the game’s colors by name, and hands the one picked back', async () => {
    const wrapper = mountField()
    await wrapper.get('[aria-haspopup="dialog"]').trigger('click')
    await flushPromises()
    const colors = byRole(page(), 'listbox', { name: 'Quick colors' })
    expect(allByRole(colors, 'option').map(nameOf)).toEqual(STAMP_COLORS.map((c) => c.name))
    expect(await axeFindings(wrapper.element)).toEqual([])

    const [, second] = STAMP_COLORS
    const option = byRole(colors, 'option', { name: second!.name })
    await option.trigger('click')
    expect(wrapper.emitted('pick')?.at(-1)).toEqual([toHexColor(second!.value)])
    wrapper.unmount()
  })
})
