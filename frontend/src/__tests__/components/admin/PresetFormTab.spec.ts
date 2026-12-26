import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import PresetFormTab from '@/components/admin/PresetFormTab.vue'
import { autoIntervalLabel } from '@/lib/constants'
import { usePatternsStore } from '@/stores/patterns'
import { usePresetsStore } from '@/stores/presets'
import { axeFindings } from '@/__tests__/axe'
import { choose } from '@/__tests__/kitControls'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(PresetFormTab, {
    global: {
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
        PatternPicker: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template:
            '<button type="button" @click="$emit(\'update:modelValue\', [4])">Blackout</button>',
        },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockResolvedValue(ok({ presets: [] }))
  api.POST.mockResolvedValue(ok({}, 201))
  usePresetsStore().newPreset()
})

describe('PresetFormTab', () => {
  it('sends an admin with no patterns to make some first', async () => {
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Preset',
      'Basics',
      'Win Patterns',
    ])
    expect(wrapper.text()).toContain('Create some win patterns first.')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what is missing beside each field, then saves the preset', async () => {
    usePatternsStore().patterns = [{ id: 4 } as never]
    const wrapper = await mountForm()
    await press(wrapper, 'Save Preset')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the preset a name.')
    expect(wrapper.text()).toContain('Pick at least one pattern.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(wrapper, 'textbox', { name: /^Name/ }).setValue('Friday Blackout')
    await press(wrapper, 'Blackout')
    // How long to wait between calls is asked only of a game that draws its own.
    expect(hasRole(wrapper, 'combobox', { name: 'Time Between Calls' })).toBe(false)
    await byRole(wrapper, 'switch', { name: 'Auto-draw' }).trigger('click')
    await choose(byRole(wrapper, 'combobox', { name: 'Time Between Calls' }), autoIntervalLabel(60))
    await press(wrapper, 'Save Preset')
    const [, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({
      name: 'Friday Blackout',
      patternIds: [4],
      auto: true,
      autoInterval: 60,
    })
  })

  it('goes back without saving', async () => {
    const wrapper = await mountForm()
    await press(wrapper, 'Cancel')
    expect(usePresetsStore().editingPreset).toBeNull()
    expect(api.POST).not.toHaveBeenCalled()
  })
})
