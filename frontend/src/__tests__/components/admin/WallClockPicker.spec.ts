import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import WallClockPicker from '@/components/admin/WallClockPicker.vue'

let wrapper: VueWrapper | undefined
afterEach(() => wrapper?.unmount())

const DAY = { month: '03', day: '20', year: '2027' }
const EVENING = { hour: '07', minute: '00', dayPeriod: 'p' }

/** Types into the field's parts, each a key at a time. */
async function type(field: VueWrapper, typed: Record<string, string>): Promise<void> {
  for (const [part, keys] of Object.entries(typed)) {
    for (const key of keys) {
      await field.get(`[data-reka-date-field-segment="${part}"]`).trigger('keydown', { key })
    }
  }
  await flushPromises()
}

/** The time the field has handed back, as the form around it holds it. */
const kept = (field: VueWrapper): unknown => (field.props() as { modelValue: string }).modelValue

async function picker(modelValue: string, timeZone: string): Promise<VueWrapper> {
  const mounted: VueWrapper = mount(WallClockPicker, {
    attachTo: document.body,
    props: {
      modelValue,
      timeZone,
      'onUpdate:modelValue': (value: string) => mounted.setProps({ modelValue: value }),
    },
  })
  wrapper = mounted
  await flushPromises()
  return mounted
}

describe('WallClockPicker', () => {
  it('keeps a time as typed in a zone picked while the field was empty', async () => {
    const field = await picker('', 'America/Chicago')
    await field.setProps({ timeZone: 'Asia/Tokyo' })
    await flushPromises()
    await type(field, { ...DAY, ...EVENING })
    expect(kept(field)).toBe('2027-03-20T19:00')
  })

  it('keeps a day typed before its zone is picked, and the time typed after', async () => {
    const field = await picker('', 'America/Chicago')
    await type(field, DAY)
    await field.setProps({ timeZone: 'Asia/Tokyo' })
    await flushPromises()
    await type(field, EVENING)
    expect(kept(field)).toBe('2027-03-20T19:00')
  })

  it('keeps a time already typed when its zone is changed', async () => {
    const field = await picker('2027-03-20T19:00', 'America/Chicago')
    await field.setProps({ timeZone: 'Asia/Tokyo' })
    await flushPromises()
    expect(kept(field)).toBe('2027-03-20T19:00')
    expect(field.get('[data-reka-date-field-segment="hour"]').text()).toBe('07')
    expect(field.get('[data-reka-date-field-segment="dayPeriod"]').text()).toBe('PM')
  })
})
