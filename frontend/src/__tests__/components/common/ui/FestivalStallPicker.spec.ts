import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import type { FestivalMap, FestivalStallOccupant } from '@/api/client'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import { axeFindings } from '@/__tests__/axe'

const maps = [{ id: 7, title: 'Obon Matsuri' }] as FestivalMap[]
const stalls = [
  { id: 11, title: 'Tea Bar', stallType: 'food', typeLabel: '', affiliateName: '' },
] as unknown as FestivalStallOccupant[]

function mountPicker(props: Record<string, unknown> = {}) {
  return mount(FestivalStallPicker, {
    props: {
      maps,
      stalls,
      festivalMapId: null,
      occupantId: null,
      festivalHelp: 'Files it under a festival.',
      stallHelp: 'Pins it to a stall.',
      ...props,
    },
    attachTo: document.body,
  })
}

describe('FestivalStallPicker', () => {
  it('offers the festivals, and a stall only once one is picked', async () => {
    const wrapper = mountPicker()
    expect(wrapper.findAll('select')).toHaveLength(1)
    expect(wrapper.text()).toContain('Obon Matsuri')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.find('select').setValue('7')
    expect(wrapper.emitted('update:festivalMapId')?.[0]).toEqual([7])
    await wrapper.find('select').setValue('')
    expect(wrapper.emitted('update:festivalMapId')?.[1]).toEqual([null])
  })

  it('asks for a festival, offering none, when the event must belong to one', async () => {
    const wrapper = mountPicker({ festivalRequired: true })
    const prompt = wrapper.find('select option')
    expect(prompt.text()).toBe('Pick a festival...')
    expect(prompt.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).not.toContain('Not part of a festival')
    expect(wrapper.find('.form-field__required').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('picks a stall on the festival', async () => {
    const wrapper = mountPicker({ festivalMapId: 7 })
    const stall = wrapper.find('select[aria-label="Festival map stall"]')
    expect(stall.text()).toContain('Tea Bar')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await stall.setValue('11')
    expect(wrapper.emitted('update:occupantId')?.[0]).toEqual([11])
  })
})
