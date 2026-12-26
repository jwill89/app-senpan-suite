import { describe, it, expect, afterEach } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { FestivalMap, FestivalStallOccupant } from '@/api/client'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import { axeFindings } from '@/__tests__/axe'
import { choose, optionsShown } from '@/__tests__/kitControls'
import { allByRole, byRole, nameOf } from '@/__tests__/queries'

const maps = [{ id: 7, title: 'Obon Matsuri' }] as FestivalMap[]
const stalls = [
  { id: 11, title: 'Tea Bar', stallType: 'food', typeLabel: '', affiliateName: '' },
] as unknown as FestivalStallOccupant[]

enableAutoUnmount(afterEach)

/** The picker, its selects' words drawn (Reka writes them a tick after mounting). */
async function mountPicker(props: Record<string, unknown> = {}) {
  const wrapper = mount(FestivalStallPicker, {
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
  await flushPromises()
  return wrapper
}

function festival(wrapper: VueWrapper) {
  return byRole(wrapper, 'combobox', { name: /^Festival/ })
}

function stall(wrapper: VueWrapper) {
  return byRole(wrapper, 'combobox', { name: 'Stall' })
}

describe('FestivalStallPicker', () => {
  it('offers the festivals, and a stall only once one is picked', async () => {
    const wrapper = await mountPicker()
    expect(allByRole(wrapper, 'combobox').map(nameOf)).toEqual(['Festival'])
    expect(festival(wrapper).text()).toBe('Not part of a festival')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await choose(festival(wrapper), 'Obon Matsuri')
    expect(wrapper.emitted('update:festivalMapId')?.[0]).toEqual([7])
  })

  it('takes the event out of its festival again', async () => {
    const wrapper = await mountPicker({ festivalMapId: 7 })
    expect(festival(wrapper).text()).toBe('Obon Matsuri')
    await choose(festival(wrapper), 'Not part of a festival')
    expect(wrapper.emitted('update:festivalMapId')?.[0]).toEqual([null])
  })

  it('asks for a festival, offering none, when the event must belong to one', async () => {
    const wrapper = await mountPicker({ festivalRequired: true })
    expect(festival(wrapper).text()).toBe('Pick a festival...')
    expect(nameOf(festival(wrapper))).toContain('(required)')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await festival(wrapper).trigger('keydown', { key: 'Enter' })
    expect(optionsShown().map((option) => option.textContent.trim())).toEqual(['Obon Matsuri'])
  })

  it('picks a stall on the festival, and unpins it', async () => {
    const wrapper = await mountPicker({ festivalMapId: 7 })
    expect(stall(wrapper).text()).toBe('Not pinned to a stall')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await choose(stall(wrapper), 'Tea Bar (Food)')
    expect(wrapper.emitted('update:occupantId')?.[0]).toEqual([11])

    await wrapper.setProps({ occupantId: 11 })
    await choose(stall(wrapper), 'Not pinned to a stall')
    expect(wrapper.emitted('update:occupantId')?.[1]).toEqual([null])
  })
})
