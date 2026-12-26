import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { KitFormField } from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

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

/** Mounts the editor in a form's field, and waits for the kit's editor to load. */
async function mountEditor(modelValue: string, props: Record<string, unknown> = {}) {
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(
          KitFormField,
          { label: 'Rules', group: true, error: props.invalid ? 'Say how it works.' : undefined },
          {
            default: (field: object) =>
              h(MarkdownEditor, { ...field, modelValue, placeholder: 'How it works', ...props }),
          },
        ),
    }),
    { attachTo: document.body, global: { stubs: { EmojiPickerModal: EmojiPickerStub } } },
  )
  wrappers.push(wrapper)
  // A lazy import, which a loaded machine (the whole check at once) can take seconds over.
  await vi.waitFor(
    async () => {
      await flushPromises()
      expect(hasRole(wrapper, 'textbox', { name: 'Rules' })).toBe(true)
    },
    { timeout: 10_000 },
  )
  return wrapper
}

/** A toolbar button, by its name. */
function tool(wrapper: VueWrapper, name: string) {
  return byRole(byRole(wrapper, 'toolbar', { name: 'Formatting' }), 'button', { name })
}

function hasTool(wrapper: VueWrapper, name: string): boolean {
  return hasRole(byRole(wrapper, 'toolbar', { name: 'Formatting' }), 'button', { name })
}

/** The text being edited: a multi-line text box, named by its field. */
function surface(wrapper: VueWrapper): HTMLElement {
  const box = byRole(wrapper, 'textbox', { name: 'Rules' })
  expect(box.attributes('aria-multiline')).toBe('true')
  return box.element as HTMLElement
}

const editor = (wrapper: VueWrapper) => wrapper.findComponent(MarkdownEditor)

/** The values the editor has emitted, newest last. */
function emitted(wrapper: VueWrapper): string[] {
  return (editor(wrapper).emitted('update:modelValue') ?? []).map(([value]) => value as string)
}

describe('MarkdownEditor', () => {
  it('loads the stored Markdown without reporting an edit', async () => {
    const wrapper = await mountEditor('**Prize:** a mount\nDraw at 8')

    expect(surface(wrapper).querySelector('strong')?.textContent).toBe('Prize:')
    expect(surface(wrapper).textContent).toBe('Prize: a mount\nDraw at 8')
    expect(emitted(wrapper)).toEqual([])
  })

  it('reports Markdown when a tool changes the text', async () => {
    const wrapper = await mountEditor('First line')

    await tool(wrapper, 'Bulleted list').trigger('click')

    expect(emitted(wrapper).at(-1)).toBe('- First line')
    expect(tool(wrapper, 'Bulleted list').attributes('aria-pressed')).toBe('true')
  })

  it('sets a heading, below the page’s own', async () => {
    const wrapper = await mountEditor('Rules')

    expect(hasTool(wrapper, 'Heading 1')).toBe(false)
    await tool(wrapper, 'Heading 2').trigger('click')

    expect(emitted(wrapper).at(-1)).toBe('## Rules')
  })

  it('offers what Discord draws, and keeps its underline, for text posted there', async () => {
    const wrapper = await mountEditor('A __quiet__ room', { dialect: 'discord' })

    expect(surface(wrapper).querySelector('u')?.textContent).toBe('quiet')
    expect(hasTool(wrapper, 'Spoiler')).toBe(true)
    expect(hasTool(wrapper, 'Divider')).toBe(false)

    await tool(wrapper, 'Bulleted list').trigger('click')
    expect(emitted(wrapper).at(-1)).toBe('- A __quiet__ room')
  })

  it('draws a Font Awesome icon for each tool', async () => {
    for (const dialect of ['commonmark', 'discord']) {
      const wrapper = await mountEditor('', { dialect })
      const tools = allByRole(byRole(wrapper, 'toolbar', { name: 'Formatting' }), 'button')
      const bare = tools.filter((t) => !t.find('.fa-stub').exists()).map(nameOf)
      // The kit's own Markdown mark: Font Awesome has it only among its brands.
      expect(bare).toEqual(['Markdown'])
    }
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

  it('reports leaving the text', async () => {
    const wrapper = await mountEditor('Details')

    surface(wrapper).dispatchEvent(new FocusEvent('focus'))
    surface(wrapper).dispatchEvent(new FocusEvent('blur'))
    await flushPromises()

    expect(editor(wrapper).emitted('blur')).toHaveLength(1)
  })

  it('marks the text itself in error, so a form can go to it', async () => {
    const wrapper = await mountEditor('', { invalid: true })
    expect(surface(wrapper).getAttribute('aria-invalid')).toBe('true')
  })

  it('has nothing axe flags', async () => {
    const wrapper = await mountEditor('Some **text**', { limit: 500 })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
