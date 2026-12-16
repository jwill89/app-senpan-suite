import { describe, it, expect } from 'vitest'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import ThemeTokenEditor from '@/components/admin/ThemeTokenEditor.vue'
import { THEME_TOKENS, defaultTokens, type ThemeTokenMeta } from '@/lib/theme-tokens'
import { auditTheme } from '@/lib/wcag'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, byText, hasRole, nameOf, type Role } from '@/__tests__/queries'

type Scope = VueWrapper | DOMWrapper<Element>

/** A token's value field: the text box its label names. */
function valueField(wrapper: VueWrapper, token: ThemeTokenMeta): DOMWrapper<Element> {
  return byRole(wrapper, 'textbox', { name: token.label })
}

/** What a control's `aria-describedby` says about it: its help, as a screen reader reads it. */
function descriptionOf(scope: Scope, control: DOMWrapper<Element>): string {
  const ids = control.attributes('aria-describedby')?.split(/\s+/) ?? []
  return ids.map((id) => scope.get(`#${CSS.escape(id)}`).text()).join(' ')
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
  it('renders one row per token plus the live preview', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    // Each token has one value field, named by its own label.
    expect(THEME_TOKENS.map((t) => valueField(wrapper, t))).toHaveLength(THEME_TOKENS.length)
    expect(hasRole(wrapper, 'button', { name: /^Live preview/ })).toBe(true)
  })

  it('emits an updated token map when a value field changes', async () => {
    const model = defaultTokens()
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: model } })

    // The first value field corresponds to the first token (page-bg).
    const firstValue = valueField(wrapper, THEME_TOKENS[0]!)
    await firstValue.setValue('#123456')

    const emits = wrapper.emitted('update:modelValue')
    expect(emits).toBeTruthy()
    const payload = emits![0]![0] as Record<string, string>
    expect(payload[THEME_TOKENS[0]!.name]).toBe('#123456')
    // The emit is a copy, not a mutation of the original model.
    expect(model[THEME_TOKENS[0]!.name]).toBe(THEME_TOKENS[0]!.default)
  })

  it('shows a WCAG compliance verdict (AAA for the default token set)', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    // The verdict is read out with the report's toggle.
    expect(byText(reportToggle(wrapper), 'WCAG AAA').exists()).toBe(true)
  })

  it('shows help text (the usage description) under every token', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    // Each token's value field is described by its help, as a screen reader reads it.
    const descs = THEME_TOKENS.map((t) => descriptionOf(wrapper, valueField(wrapper, t)))
    expect(descs).toHaveLength(THEME_TOKENS.length)
    expect(descs).toEqual(THEME_TOKENS.map((t) => t.desc))
    // The first token (page-bg) shows its description.
    expect(descs[0]).toBe(THEME_TOKENS[0]!.desc)
    expect(descs[0]!.length).toBeGreaterThan(0)
  })

  it('has a preview element for every audited pairing (so "Find" always lands)', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    const ids = auditTheme(defaultTokens()).results.map((r) => r.id)
    for (const id of ids) {
      // data-pair lists space-separated ids; match the whole token (~=).
      const el = wrapper.find(`[data-pair~="${id}"]`)
      expect(el.exists(), `preview is missing an element for pairing "${id}"`).toBe(true)
    }
  })

  it('includes the neutral button, link, and winner chip in the preview', () => {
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
    const neutral = pair('neutral-btn')
    expect(isRole(neutral, 'button')).toBe(true)
    expect(neutral.classes()).toContain('btn-neutral')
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

  it('uses a native color input for solid tokens and a picker button for alpha tokens', () => {
    const wrapper = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    const solid = THEME_TOKENS.filter((t) => !t.alpha).length
    const alpha = THEME_TOKENS.filter((t) => t.alpha).length
    // Solid tokens get the lightweight native picker; alpha tokens get a swatch
    // button that opens the cross-browser (alpha-capable) Chrome picker.
    expect(wrapper.findAll('input[type="color"]')).toHaveLength(solid)
    expect(
      allByRole(wrapper, 'button', { name: /^Choose .+ color and opacity$/ }).map(nameOf),
    ).toEqual(THEME_TOKENS.filter((t) => t.alpha).map((t) => `Choose ${t.label} color and opacity`))
    expect(alpha).toBeGreaterThan(0)
  })

  it('has nothing axe flags, for a passing theme or a failing one', async () => {
    const passing = mount(ThemeTokenEditor, { props: { modelValue: defaultTokens() } })
    expect(await axeFindings(passing.element)).toEqual([])

    const broken = { ...defaultTokens(), text: '#1a1c17', 'page-bg': '#1a1c17' }
    const failing = mount(ThemeTokenEditor, { props: { modelValue: broken } })
    expect(await axeFindings(failing.element)).toEqual([])
  })
})
