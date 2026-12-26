<script setup lang="ts">
/**
 * What an admin can do to an item, in the one order every system keeps: the system's own
 * first (the default slot, a `RecordAction` each), then Edit, Duplicate, Copy Link, Close
 * or Reopen, and Delete. The list's rows and the item's page both draw it, so nothing
 * needs an item opened first and the order can't drift (docs/admin-ui.md).
 *
 * An item still a draft has Open in Close's place, since it isn't open to close.
 *
 * A closed item can't be edited until it is reopened, so its Edit is left out. So is one's
 * whose own page is where it is edited (`editedHere`), on that page.
 */
import { computed } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import RecordAction from './RecordAction.vue'
import { useUiStore } from '@/stores/ui'
import type { AdminRecord } from '@/lib/records'

const props = defineProps<{
  record: Pick<AdminRecord, 'title' | 'status'>
  /** Drawn in a list's row, as icons. */
  row?: boolean
  /** The item's public page, which adds Copy Link. */
  page?: RouteLocationRaw
  /** The words of the link button for an item whose link the server makes, sending `link`. */
  linkLabel?: string
  editedHere?: boolean
}>()

const emit = defineEmits<{
  edit: []
  duplicate: []
  link: []
  /** Close it, or with `false` open it, for the first time or again. */
  setClosed: [closed: boolean]
  delete: []
}>()

defineSlots<{ default?: () => unknown }>()

const router = useRouter()
const ui = useUiStore()

const closed = computed(() => props.record.status === 'closed')
const draft = computed(() => props.record.status === 'draft')
const name = computed(() => (props.row ? props.record.title : undefined))

function copyLink(): void {
  if (props.linkLabel) {
    emit('link')
  } else if (props.page) {
    ui.copyToClipboard(window.location.origin + router.resolve(props.page).href, 'Link copied')
  }
}
</script>

<template>
  <div class="record-actions" :class="{ 'record-actions--row': row }">
    <slot />
    <RecordAction
      v-if="!closed && !editedHere"
      label="Edit"
      :icon="['fas', 'pen-to-square']"
      variant="success"
      :record="name"
      @click="emit('edit')"
    />
    <RecordAction
      label="Duplicate"
      :icon="['fas', 'copy']"
      :record="name"
      @click="emit('duplicate')"
    />
    <RecordAction
      v-if="page || linkLabel"
      :label="linkLabel ?? 'Copy Link'"
      :icon="['fas', 'link']"
      :record="name"
      @click="copyLink"
    />
    <RecordAction
      v-if="draft"
      label="Open"
      :icon="['fas', 'lock-open']"
      variant="success"
      :record="name"
      @click="emit('setClosed', false)"
    />
    <RecordAction
      v-else
      :label="closed ? 'Reopen' : 'Close'"
      :icon="['fas', closed ? 'rotate' : 'lock']"
      variant="warning"
      :record="name"
      @click="emit('setClosed', !closed)"
    />
    <RecordAction
      label="Delete"
      :icon="['fas', 'trash']"
      variant="danger"
      :record="name"
      @click="emit('delete')"
    />
  </div>
</template>
