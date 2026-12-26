import { nextTick } from 'vue'
import { describe, it, expect, vi } from 'vitest'
import { KitColorField } from '@jwill89/shared-components-vue'
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import ThemeTokenEditor from '@/components/admin/ThemeTokenEditor.vue'
import { THEME_TOKENS, defaultTokens } from '@/lib/theme-tokens'
import { auditTheme } from '@/lib/wcag'
import { axeFindings } from '@/__tests__/axe'
import { controlLabeled } from '@/__tests__/labels'
import { allByRole, byRole, byText, hasRole, nameOf, type Role } from '@/__tests__/queries'

type Scope = VueWrapper | DOMWrapper<Element>

/** What a control's `aria-describedby` says about it: its help, as a screen reader reads it. */
function descriptionOf(scope: Scope, control: Pick<DOMWrapper<Element>, 'attributes'>): string {
  const ids = control.attributes('aria-describedby')?.split(/\s+/) ?? []
  return ids.map((id) => scope.get(`#${CSS.escape(id)}`).text()).join(' ')
}

/** The kit's color field of a token, by its place among them. */
function fieldOf(wrapper: VueWrapper, name: string) {
  return wrapper.findAllComponents(KitColorField)[THEME_TOKENS.findIndex((t) => t.name === name)]!
}

/** Whether an element itself has `role` (not just something inside it). */
function isRole(element: DOMWrapper<Element>, role: Role): boolean {
  return allByRole(element, role, { hidden: true }).some(
    (found) => found.element === element.element,
  )
}

/** The first list after a heading: the items the heading introduces. */
function listAfter(scope: Scope, heading: DOMWrapper<Element>): DOMWrapper<Element> {
  const list = allByRole(scope, 'list').find(
    ({ element }) =>
      (heading.element.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  )
  if (!list) {
    throw new Error(`No list follows the heading ${nameOf(heading)}`)
  }
  return list
}

/** The WCAG report's toggle: it names the report and carries its verdict. */
function reportToggle(wrapper: VueWrapper): DOMWrapper<Element> {
  return byRole(wrapper, 'button', { name: /^Check WCAG compliance/ })
}

describe('ThemeTokenEditor', () => {
  it('renders one color field per token, showing its color, plus the live preview', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    const solid = THEME_TOKENS.filter((t) => !t.alpha)
    expect(solid.map((t) => controlLabeled(wrapper, t.label).text())).toEqual(
      solid.map((t) => t.default),
    )
    expect(hasRole(wrapper, 'button', { name: /^Live preview/ })).toBe(true)
  })

  it('emits a copy of the token map with a chosen color', () => {
    const model = defaultTokens()
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: model } })
    fieldOf(wrapper, 'page-bg').vm.$emit('update:modelValue', '#123456')
    expect(wrapper.emitted('update:modelValue')).toEqual([[{ ...model, 'page-bg': '#123456' }]])
    // The emit is a copy, not a mutation of the original model.
    expect(model['page-bg']).toBe(THEME_TOKENS[0]!.default)
  })

  it('goes back to a token’s default when its color is cleared', async () => {
    const model = { ...defaultTokens(), 'page-bg': '#123456' }
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: model } })
    await byRole(wrapper, 'button', { name: 'Back to the default: Page background' }).trigger(
      'click',
    )
    expect(wrapper.emitted('update:modelValue')).toEqual([[defaultTokens()]])
  })

  it('keeps a see-through color as rgb() with its opacity', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    const field = fieldOf(wrapper, 'shadow')
    expect(field.props('modelValue')).toBe('#00000080')
    field.vm.$emit('update:modelValue', '#11223340')
    const [map] = wrapper.emitted('update:modelValue')?.at(-1) as [Record<string, string>]
    expect(map.shadow).toBe('rgb(17 34 51 / 25%)')
  })

  it('shows a WCAG compliance verdict (AAA for the default token set)', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    // The verdict is read out with the report's toggle.
    expect(byText(reportToggle(wrapper), 'WCAG AAA').exists()).toBe(true)
  })

  it('shows help text (the usage description) under every token', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    // Each token's color field is described by its color and its help, as a screen reader
    // reads it.
    const descs = THEME_TOKENS.map((t) => descriptionOf(wrapper, controlLabeled(wrapper, t.label)))
    expect(descs).toHaveLength(THEME_TOKENS.length)
    expect(descs.map((desc, i) => desc.endsWith(` ${THEME_TOKENS[i]!.desc}`))).not.toContain(false)
    expect(descs[0]).toBe(`#1a1c17 ${THEME_TOKENS[0]!.desc}`)
  })

  it('has a preview element for every audited pairing (so "Find" always lands)', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    const ids = new Set(auditTheme(defaultTokens()).results.map((r) => r.preview))
    for (const id of ids) {
      // data-pair lists space-separated ids; match the whole token (~=).
      const el = wrapper.find(`[data-pair~="${id}"]`)
      expect(el.exists(), `preview is missing an element for pairing "${id}"`).toBe(true)
    }
  })

  it('shows every kind of button, a link and a winner chip in the preview', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    // Anchored on the pairing id (what "Find in preview" queries), then held to the
    // kind of thing it is by its role. The preview is built from the app's own
    // objects, so the real global class is also asserted: that is what proves it
    // looks like the app, a look no role or state carries.
    const pair = (id: string) => {
      const found = wrapper.find(`[data-pair~="${id}"]`)
      expect(found.exists(), `the preview has nothing for "${id}"`).toBe(true)
      return found
    }
    for (const variant of ['primary', 'danger', 'success', 'warning']) {
      expect(isRole(pair(`kit-button-${variant}`), 'button')).toBe(true)
    }
    expect(isRole(pair('link-panel'), 'link')).toBe(true)
    const chip = pair('winner-chip')
    expect(chip.text()).toBe('ABC123')
    expect(chip.classes()).toContain('winner-chip')
  })

  it('renders detailed findings with a live contrast chip for a failing theme', async () => {
    // text == page-bg fails the body/page pairing.
    const broken = { ...defaultTokens(), text: '#1a1c17', 'page-bg': '#1a1c17' }
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: broken } })
    // Opened, as a person reads it: the failures are listed under their heading.
    await reportToggle(wrapper).trigger('click')
    const failing = byRole(wrapper, 'heading', { name: /^Fails AA/ })
    const findings = allByRole(listAfter(wrapper, failing), 'listitem')
    expect(findings.length).toBeGreaterThan(0)
    // `--fail` is the class a failing pairing actually produces (PairStatus is
    // 'fail' | 'aa' | 'aaa'). Assert the modifier the stylesheet really styles, or
    // the test would pass while every error row rendered untinted: a tint is a look
    // alone, with no role or state to read instead.
    expect(findings.every((f) => f.classes('wcag-finding--fail'))).toBe(true)
    // Each finding carries a chip (its sample glyph in the pairing's colors) and a
    // Find-in-preview button.
    const first = findings[0]!
    const error = auditTheme(broken).errors[0]!
    expect(byText(first, error.sample).exists()).toBe(true)
    expect(hasRole(first, 'button', { name: 'Find' })).toBe(true)
    expect(byText(first, /--/).text()).toContain('--')
  })

  it('opens the preview and flashes the part a finding is about', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    const broken = { ...defaultTokens(), text: '#1a1c17', 'page-bg': '#1a1c17' }
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: broken } })
    await reportToggle(wrapper).trigger('click')
    await allByRole(wrapper, 'button', { name: 'Find' })[0]!.trigger('click')
    await flushPromises()
    const preview = byRole(wrapper, 'button', { name: /^Live preview/ })
    expect(preview.attributes('aria-expanded')).toBe('true')
    // The flash is a look alone, with no role or state to read instead.
    expect(wrapper.find('.theme-preview-flash').attributes('data-pair')).toContain('body-page')
  })

  it('has nothing axe flags, for a passing theme or a failing one', async () => {
    const passing = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    await nextTick()
    expect(await axeFindings(passing.element)).toEqual([])

    const broken = { ...defaultTokens(), text: '#1a1c17', 'page-bg': '#1a1c17' }
    const failing = mount(ThemeTokenEditor, { props: { modelValue: broken } })
    await nextTick()
    expect(await axeFindings(failing.element)).toEqual([])
  })
})
