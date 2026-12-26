import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ThemesTab from '@/components/admin/ThemesTab.vue'
import { defaultTokens } from '@/lib/theme-tokens'
import { useStylesStore } from '@/stores/styles'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, hasRole } from '@/__tests__/queries'

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

const LIST = [
  { id: 1, name: 'Lantern Night', isPublic: true, createdAt: null },
  { id: 2, name: 'Fog', isPublic: false, createdAt: null },
  { id: 3, name: 'Toji', isPublic: false, createdAt: null },
]

/** Each theme's own colors: a passing one, one below AA and one short of AAA. */
const TOKENS: Record<number, Record<string, string>> = {
  1: {},
  2: { text: '#3a3d30' },
  3: { 'text-muted': '#a9aa9c' },
}

function answer(data: unknown) {
  return { data, response: new Response() }
}

function theme(id: number) {
  const { name, isPublic } = LIST.find((each) => each.id === id)!
  return { id, name, isPublic, tokens: TOKENS[id], boardFlourish: '', numberFlourish: '' }
}

function setup() {
  const styles = useStylesStore()
  styles.styles = LIST
  styles.activeStyleId = 1
  return {
    styles,
    wrapper: mount(ThemesTab, {
      global: { stubs: { ThemeTokenEditor: true, ImagePicker: true, 'font-awesome-icon': true } },
    }),
  }
}

/** The themes' rows, as they read. */
function rows(wrapper: ReturnType<typeof setup>['wrapper']): string[] {
  return allByRole(wrapper, 'button')
    .filter((button) => LIST.some(({ name }) => button.text().startsWith(name)))
    .map((button) => button.text().replace(/\s+/g, ' '))
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  api.GET.mockImplementation((_path: string, { params }: { params: { path: { id: number } } }) =>
    Promise.resolve(answer(theme(params.path.id))),
  )
})

describe('ThemesTab', () => {
  it('opens a theme by its button, which then says it is the one open', async () => {
    const { wrapper } = setup()
    await byRole(wrapper, 'button', { name: /^Fog/ }).trigger('click')
    await flushPromises()
    expect(byRole(wrapper, 'button', { name: /^Fog/ }).attributes('aria-current')).toBe('true')
    expect(byRole(wrapper, 'textbox', { name: /^Theme name/ }).element).toHaveProperty(
      'value',
      'Fog',
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('measures every theme and says beside each how it did', async () => {
    const { wrapper } = setup()
    await byRole(wrapper, 'button', { name: 'Check All Themes' }).trigger('click')
    await flushPromises()
    expect(api.GET).toHaveBeenCalledTimes(3)
    const [lantern, fog, toji] = rows(wrapper)
    expect(lantern).toContain('Contrast: AAA')
    expect(fog).toMatch(/Contrast: \d+ below AA$/)
    expect(toji).toMatch(/Contrast: \d+ short of AAA$/)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('measures a theme again once it is saved', async () => {
    const { wrapper, styles } = setup()
    await byRole(wrapper, 'button', { name: 'Check All Themes' }).trigger('click')
    await flushPromises()
    styles.editingStyle = { ...theme(2), tokens: defaultTokens() }
    styles.savingStyle = true
    await flushPromises()
    styles.savingStyle = false
    await flushPromises()
    expect(rows(wrapper)[1]).toContain('Contrast: AAA')
  })

  it('says why when a theme can’t be read, and can be asked again', async () => {
    api.GET.mockRejectedValue(new Error('No answer'))
    const { wrapper } = setup()
    const notify = vi.spyOn(useUiStore(), 'notify')
    await byRole(wrapper, 'button', { name: 'Check All Themes' }).trigger('click')
    await flushPromises()
    expect(notify).toHaveBeenCalledWith('No answer', 'error')
    expect(rows(wrapper).join()).not.toContain('Contrast')
    expect(hasRole(wrapper, 'button', { name: 'Check All Themes' })).toBe(true)
  })
})
