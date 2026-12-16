import { describe, it, expect } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import type { FestivalMap, FestivalStallOccupant } from '@/api/client'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, byText, nameOf } from '@/__tests__/queries'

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

/** The festival picker, by its name ("Linked festival map" today, its label in the kit). */
function festival(wrapper: VueWrapper) {
  return byRole(wrapper, 'combobox', { name: /festival map$/i })
}

function stall(wrapper: VueWrapper) {
  return byRole(wrapper, 'combobox', { name: /stall$/i })
}

describe('FestivalStallPicker', () => {
  it('offers the festivals, and a stall only once one is picked', async () => {
    const wrapper = mountPicker()
    expect(allByRole(wrapper, 'combobox').map(nameOf)).toEqual([nameOf(festival(wrapper))])
    expect(wrapper.text()).toContain('Obon Matsuri')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await festival(wrapper).setValue('7')
    expect(wrapper.emitted('update:festivalMapId')?.[0]).toEqual([7])
    await festival(wrapper).setValue('')
    expect(wrapper.emitted('update:festivalMapId')?.[1]).toEqual([null])
  })

  it('asks for a festival, offering none, when the event must belong to one', async () => {
    const wrapper = mountPicker({ festivalRequired: true })
    const [prompt] = allByRole(festival(wrapper), 'option')
    expect(prompt!.text()).toBe('Pick a festival...')
    expect(prompt!.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).not.toContain('Not part of a festival')
    // The label carries the required marker, for the eye (the select itself says nothing).
    expect(byText(wrapper, 'Festival Map*').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('picks a stall on the festival', async () => {
    const wrapper = mountPicker({ festivalMapId: 7 })
    expect(stall(wrapper).text()).toContain('Tea Bar')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await stall(wrapper).setValue('11')
    expect(wrapper.emitted('update:occupantId')?.[0]).toEqual([11])
  })
})
