import { describe, it, expect } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import GposeTurnNotice from '@/components/player/GposeTurnNotice.vue'
import { axeFindings } from '@/__tests__/axe'

describe('GposeTurnNotice', () => {
  it("shows each booth's details under a heading saying it is the visitor's turn", async () => {
    const wrapper = mount(GposeTurnNotice, {
      props: { turns: [{ boothTitle: 'Lantern Gpose', details: 'Stand on the **X**.' }] },
      global: {
        stubs: { MarkdownText: { props: ['source'], template: '<div>{{ source }}</div>' } },
      },
    })
    await flushPromises()
    expect(wrapper.get('h3').text()).toBe("It's your turn at Lantern Gpose!")
    expect(wrapper.text()).toContain('Stand on the **X**.')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('renders nothing when no turn is due', () => {
    const wrapper = mount(GposeTurnNotice, { props: { turns: [] } })
    expect(wrapper.find('section').exists()).toBe(false)
  })
})
