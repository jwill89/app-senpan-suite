<script setup lang="ts">
/**
 * The Markdown editor: the kit's, with Senpan's icons and its emoji picker. The value is the
 * Markdown the app stores. `dialect` says who reads it: `commonmark` for the site's own pages,
 * which draw it with markdown-it, and `discord` for text that is posted to Discord, where `__`
 * is an underline and `||` a spoiler.
 *
 * It sits in a `group` KitFormField and takes what the field gives any control
 * (`v-bind="field"`). The kit's editor loads as the first one is drawn, so a page with none
 * never carries it.
 */
import { defineAsyncComponent, nextTick, ref, shallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import type { KitEditorExtension } from '@jwill89/shared-components-vue/editor'
import EmojiPickerModal from '@/components/common/EmojiPickerModal.vue'

withDefaults(
  defineProps<{
    id?: string
    labelledBy?: string
    describedBy?: string
    invalid?: boolean
    dialect?: 'commonmark' | 'discord'
    /** The most characters the server takes, counted under the text; no count without one. */
    limit?: number
    placeholder?: string
    /** A line or two: a question's help, a section's description. */
    short?: boolean
  }>(),
  {
    id: undefined,
    labelledBy: undefined,
    describedBy: undefined,
    invalid: false,
    dialect: 'commonmark',
    limit: undefined,
    placeholder: '',
    short: false,
  },
)
const emit = defineEmits<{ blur: [] }>()
const model = defineModel<string>({ required: true })

/** The editor an emoji is being picked for. */
const picking = shallowRef<Editor | null>(null)
const extensions = ref<KitEditorExtension[]>([])

const KitMarkdownEditor = defineAsyncComponent(async () => {
  const [{ KitMarkdownEditor: editor }, { Extension }] = await Promise.all([
    import('@jwill89/shared-components-vue/editor'),
    import('@tiptap/core'),
  ])
  extensions.value = [
    {
      extension: Extension.create({ name: 'senpanEmoji' }),
      tool: {
        name: 'emoji',
        label: 'Emoji',
        glyph: ':)',
        run: (at) => {
          picking.value = at
        },
      },
    },
  ]
  return editor
})

const ICONS = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strike: 'strikethrough',
  code: 'code',
  spoiler: 'eye-slash',
  'heading-1': 'h1',
  'heading-2': 'h2',
  'heading-3': 'h3',
  subtext: 'subscript',
  blockquote: 'block-quote',
  bulletList: 'list-ul',
  orderedList: 'list-ol',
  codeBlock: 'square-code',
  horizontalRule: 'horizontal-rule',
  link: 'link',
  time: 'clock',
  emoji: 'face-smile',
}

/**
 * Puts the picked emoji in where the cursor was, as the character itself: a `:shortcode:` is
 * one only Discord reads. It waits for the picker to close, which gives the focus back.
 */
async function pickEmoji(emoji: string): Promise<void> {
  const editor = picking.value
  picking.value = null
  await nextTick()
  editor?.chain().focus().insertContent({ type: 'text', text: emoji }).run()
}
</script>

<template>
  <div class="markdown-editor" :class="{ 'markdown-editor--short': short }">
    <KitMarkdownEditor
      :id="id"
      v-model="model"
      :labelled-by="labelledBy"
      :described-by="describedBy"
      :invalid="invalid"
      :dialect="dialect"
      :limit="limit"
      :placeholder="placeholder"
      :extensions="extensions"
      @blur="emit('blur')"
    >
      <template v-for="(icon, name) in ICONS" :key="name" #[`tool-${name}`]>
        <font-awesome-icon :icon="['fas', icon]" />
      </template>
    </KitMarkdownEditor>
    <EmojiPickerModal v-if="picking" @select="pickEmoji" @close="picking = null" />
  </div>
</template>
