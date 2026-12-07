<script setup lang="ts">
/**
 * "Copy Link": copies the full address of a public page to the clipboard, for staff
 * to paste into Discord or a plan. It works whether or not the page shows anything
 * yet (a raffle not open, a festival not published), so the link can go into an
 * announcement before the day. The address comes from the router, so it follows the
 * routes as they are.
 */
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { useUiStore } from '@/stores/ui'

const props = withDefaults(
  defineProps<{
    /** The public page, as a route location: `{ name: 'raffle-detail', params: { id } }`. */
    to: RouteLocationRaw
    /** The hover text saying which page the link opens. */
    title?: string
  }>(),
  { title: 'Copy the link to the public page' },
)

const router = useRouter()
const ui = useUiStore()

function copy(): void {
  ui.copyToClipboard(window.location.origin + router.resolve(props.to).href, 'Link copied')
}
</script>

<template>
  <button type="button" class="btn-view btn-sm" :title="title" @click="copy">
    <font-awesome-icon :icon="['fas', 'link']" /> Copy Link
  </button>
</template>
