import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import MomentText from '@/components/common/ui/MomentText.vue'

/** The pieces a line may break between. */
function pieces(text: string): string[] {
  return mount(MomentText, { props: { text } })
    .findAll('.moment-text__piece')
    .map((piece) => piece.text())
}

describe('MomentText', () => {
  it.each([
    ['Dec 26, 2026, 4:32 AM', ['Dec 26, 2026,', '4:32 AM']],
    ['Sat, Dec 26, 6:00 PM - 6:15 PM', ['Sat, Dec 26,', '6:00 PM -', '6:15 PM']],
    [
      'Dec 24, 2026, 12:00 PM - Jan 24, 2027, 12:00 PM',
      ['Dec 24, 2026,', '12:00 PM -', 'Jan 24, 2027,', '12:00 PM'],
    ],
    ['Always open', ['Always open']],
  ])('breaks %s only between its days and its times', (text, expected) => {
    expect(pieces(text)).toEqual(expected)
  })

  it('reads as the text it was given', () => {
    const text = 'Dec 24, 2026, 12:00 PM - Jan 24, 2027, 12:00 PM'
    expect(mount(() => h('p', [h(MomentText, { text })])).text()).toBe(text)
  })
})
