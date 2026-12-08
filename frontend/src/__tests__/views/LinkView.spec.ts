import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

const route = vi.hoisted((): { query: Record<string, string> } => ({ query: {} }))
vi.mock('vue-router', () => ({ useRoute: () => route }))

import LinkView from '@/views/LinkView.vue'
import { axeFindings } from '@/__tests__/axe'

describe('LinkView', () => {
  it.each([
    ['invalid', 'Link Not Valid', 'Ask whoever sent it for a new one.'],
    ['busy', 'Too Many Tries', 'Wait ten minutes'],
    ['failed', 'Link Didn’t Open', 'Try it again in a moment.'],
  ])('says why a link opened nothing (%s)', async (error, heading, text) => {
    route.query = { error }
    const wrapper = mount(LinkView)
    expect(wrapper.get('h2').text()).toBe(heading)
    expect(wrapper.text()).toContain(text)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('reads a reason it doesn’t know, or none, as a link that isn’t valid', () => {
    const queries: Record<string, string>[] = [{ error: 'other' }, {}]
    for (const query of queries) {
      route.query = query
      expect(mount(LinkView).get('h2').text()).toBe('Link Not Valid')
    }
  })
})
