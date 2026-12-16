import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FormField from '@/components/common/ui/FormField.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

// jsdom lays nothing out, and ProseMirror measures the selection to scroll it into
// view whenever the editor takes focus.
const measured = {
  getClientRects: Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects'),
  getBoundingClientRect: Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect'),
  elementFromPoint: Object.getOwnPropertyDescriptor(document, 'elementFromPoint'),
}

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0)
  document.elementFromPoint = () => null
})

afterAll(() => {
  for (const [target, name] of [
    [Range.prototype, 'getClientRects'],
    [Range.prototype, 'getBoundingClientRect'],
    [document, 'elementFromPoint'],
  ] as const) {
    const original = measured[name]
    if (original) {
      Object.defineProperty(target, name, original)
    } else {
      Reflect.deleteProperty(target, name)
    }
  }
})

/** Stands in for the emoji picker modal, which loads the real picker. */
const EmojiPickerStub = defineComponent({
  name: 'EmojiPickerModal',
  emits: ['select', 'close'],
  setup: () => () => h('div', { class: 'emoji-picker-stub' }),
})

const wrappers: VueWrapper[] = []

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  document.body.innerHTML = ''
})

/** Mounts the editor and waits for its engine to load. */
async function mountEditor(modelValue: string, placeholder = 'Describe the raffle') {
  const wrapper = mount(MarkdownEditor, {
    props: { modelValue, placeholder, minHeight: '120px' },
    attachTo: document.body,
    global: { stubs: { EmojiPickerModal: EmojiPickerStub } },
  })
  wrappers.push(wrapper)
  // The engine is a lazy import, which a loaded machine (the whole check at once) can
  // take seconds to resolve.
  await vi.waitFor(
    async () => {
      await flushPromises()
      expect(tool(wrapper, 'Bold').attributes('disabled')).toBeUndefined()
    },
    { timeout: 10_000 },
  )
  return wrapper
}

/** A toolbar button, by its name. */
function tool(wrapper: VueWrapper, name: string) {
  return byRole(byRole(wrapper, 'toolbar', { name: 'Formatting' }), 'button', { name })
}

/** The text being edited: a multi-line text box named by the placeholder. */
function surface(wrapper: VueWrapper, name = 'Describe the raffle'): HTMLElement {
  const box = byRole(wrapper, 'textbox', { name })
  expect(box.attributes('aria-multiline')).toBe('true')
  return box.element as HTMLElement
}

/** The text-style picker, a select today. */
function textStyle(wrapper: VueWrapper) {
  return byRole(wrapper, 'combobox', { name: 'Text style' })
}

/** The link row's address box. */
function linkAddress(wrapper: VueWrapper) {
  return byRole(wrapper, 'textbox', { name: 'Link address' })
}

/**
 * What describes a control, as a screen reader reads it after the name: the text of the
 * elements its `aria-describedby` names.
 */
function description(control: DOMWrapper<Element>): string {
  const ids = control.attributes('aria-describedby')?.split(/\s+/).filter(Boolean) ?? []
  return ids.map((id) => document.getElementById(id)?.textContent.trim() ?? '').join(' ')
}

/** The values the editor has emitted, newest last. */
function emitted(wrapper: VueWrapper): string[] {
  return (wrapper.emitted('update:modelValue') ?? []).map(([value]) => value as string)
}

describe('MarkdownEditor', () => {
  it('loads the stored Markdown without reporting an edit', async () => {
    const wrapper = await mountEditor('**Prize:** a mount\nDraw at 8')

    expect(surface(wrapper).querySelector('strong')?.textContent).toBe('Prize:')
    expect(surface(wrapper).querySelector('br')).not.toBeNull()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('reports Markdown when a toolbar button changes the text', async () => {
    const wrapper = await mountEditor('First line')

    await tool(wrapper, 'Bulleted list').trigger('click')

    expect(emitted(wrapper).at(-1)).toBe('- First line')
    expect(tool(wrapper, 'Bulleted list').attributes('aria-pressed')).toBe('true')
  })

  it('sets a heading from the text-style picker', async () => {
    const wrapper = await mountEditor('Rules')

    await textStyle(wrapper).setValue('h2')

    expect(emitted(wrapper).at(-1)).toBe('## Rules')
  })

  it('replaces the text when the value changes from outside, without echoing it', async () => {
    const wrapper = await mountEditor('Old text')

    await wrapper.setProps({ modelValue: '# New title\n\nNew body' })
    await flushPromises()

    const box = new DOMWrapper(surface(wrapper))
    expect(byRole(box, 'heading', { level: 1 }).text()).toBe('New title')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('inserts a picked emoji as the character itself', async () => {
    const wrapper = await mountEditor('Party')

    await tool(wrapper, 'Emoji').trigger('click')
    const picker = wrapper.findComponent(EmojiPickerStub)
    expect(picker.exists()).toBe(true)
    picker.vm.$emit('select', '🎉')
    await flushPromises()

    expect(wrapper.findComponent(EmojiPickerStub).exists()).toBe(false)
    expect(emitted(wrapper).at(-1)).toContain('🎉')
    expect(emitted(wrapper).at(-1)).not.toContain(':')
  })

  it('adds a typed address as a link', async () => {
    const wrapper = await mountEditor('')

    await tool(wrapper, 'Link').trigger('click')
    await linkAddress(wrapper).setValue('example.com/shop')
    await byRole(wrapper, 'button', { name: 'Apply' }).trigger('click')

    expect(emitted(wrapper).at(-1)).toBe('<https://example.com/shop>')
    // The link row has closed.
    expect(hasRole(wrapper, 'textbox', { name: 'Link address' })).toBe(false)
    expect(hasRole(wrapper, 'button', { name: 'Apply' })).toBe(false)
  })

  it('refuses an address that is not a web or email address', async () => {
    const wrapper = await mountEditor('Click')

    await tool(wrapper, 'Link').trigger('click')
    const input = linkAddress(wrapper)
    await input.setValue('javascript:alert(1)')
    await byRole(wrapper, 'button', { name: 'Apply' }).trigger('click')

    expect(input.attributes('aria-invalid')).toBe('true')
    expect(description(input)).toBe(
      'Use a web address (https://...) or an email address (mailto:...).',
    )
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('reports leaving the text', async () => {
    const wrapper = await mountEditor('Details')

    surface(wrapper).dispatchEvent(new FocusEvent('focus'))
    surface(wrapper).dispatchEvent(new FocusEvent('blur'))
    await flushPromises()

    expect(wrapper.emitted('blur')).toHaveLength(1)
  })

  it("leaves a form field's label off its text-style picker", async () => {
    const wrapper = mount(FormField, {
      props: { label: 'Rules' },
      slots: { default: () => h(MarkdownEditor, { modelValue: '', placeholder: 'Rules' }) },
      attachTo: document.body,
      global: { stubs: { EmojiPickerModal: EmojiPickerStub } },
    })
    wrappers.push(wrapper)
    await flushPromises()

    expect(wrapper.find('label').attributes('for')).toBeUndefined()
    expect(textStyle(wrapper).attributes('id')).toBeUndefined()
  })

  it('has nothing axe flags, with the link row open', async () => {
    const wrapper = await mountEditor('Some **text**')
    await tool(wrapper, 'Link').trigger('click')
    expect(hasRole(wrapper, 'textbox', { name: 'Link address' })).toBe(true)

    // The editor's roots and the host they are mounted in.
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
