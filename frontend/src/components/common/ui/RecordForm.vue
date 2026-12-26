<script setup lang="ts">
/**
 * The form every system makes and edits its items in (docs/admin-ui.md): the header with
 * Back, the groups of fields each in a box of its own, and the save bar, which stays at
 * the foot of the screen so Save is never out of sight.
 *
 * Its groups are `FormSection`s in the default slot, a `half` one sharing its row with the
 * next. The slot is given `problems`: what is wrong with each field, by its name, and
 * nothing until Save has been pressed once, so a new form doesn't open in error. Save is
 * never grayed out: with something missing, it shows what beside each field and goes to
 * the first: a field marked invalid, or, where a list has nothing in it yet, the button that
 * adds to it, which the form marks `data-missing`.
 *
 * A field may be out of sight, in a part of the form not open: `refused` says Save found
 * something missing before the form goes to it, for the page to open that part.
 *
 * It is a box, not a `<form>`: the Markdown editor's link bar is a form of its own, whose
 * submit would reach one around it and save the item.
 */
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import { KitSaveBar } from '@jwill89/shared-components-vue'
import AdminPanel from './AdminPanel.vue'
import SubPageHeader from './SubPageHeader.vue'

type Problems = Partial<Record<string, string>>

const props = defineProps<{
  /** "New Raffle", or "Edit Raffle". */
  title: string
  icon: [IconPrefix, string]
  /** What is edited, so the save bar can say whether it has changed. */
  form: object
  /** The save button's words: "Save Raffle". */
  saveLabel: string
  saving: boolean
  /** What is wrong with each field, by its name; empty once it can be saved. */
  problems: Problems
}>()

const emit = defineEmits<{ save: []; cancel: []; refused: [] }>()

defineSlots<{ default: (props: { problems: Problems }) => unknown }>()

const fields = useTemplateRef<HTMLDivElement>('fields')
const tried = ref(false)
const shown = computed<Problems>(() => (tried.value ? props.problems : {}))
const complete = computed(() => Object.values(props.problems).every((problem) => !problem))

const opened = JSON.stringify(props.form)
const status = computed(() => {
  if (tried.value && !complete.value) {
    return 'Something is missing: see the marked fields.'
  }
  return JSON.stringify(props.form) === opened ? 'No changes yet.' : 'You have unsaved changes.'
})

async function save(): Promise<void> {
  if (props.saving) {
    return
  }
  tried.value = true
  if (complete.value) {
    emit('save')
    return
  }
  emit('refused')
  await nextTick()
  fields.value?.querySelector<HTMLElement>('[aria-invalid="true"], [data-missing]')?.focus()
}
</script>

<template>
  <AdminPanel>
    <SubPageHeader :icon="icon" :title="title" @back="emit('cancel')" />
    <div ref="fields" class="record-form">
      <div class="record-form-groups"><slot :problems="shown" /></div>
      <KitSaveBar
        :state="saving ? 'saving' : 'dirty'"
        :dirty-text="status"
        :save-label="saveLabel"
        discard-label="Cancel"
        @save="save"
        @discard="emit('cancel')"
      />
    </div>
  </AdminPanel>
</template>
