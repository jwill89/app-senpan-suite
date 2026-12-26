<script setup lang="ts">
/**
 * The sticky alerts, stacked in the page's top corner until dismissed: something happened
 * that someone should go and act on (a tea room unlocked, a gpose slot about to start). The
 * toasts, which only say how an action went, share the corner and start under the last of
 * them, so neither ever covers the other.
 */
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import { KitAlert, KitButton } from '@jwill89/shared-components-vue'
import { useUiStore, type UiAlert } from '@/stores/ui'

const ui = useUiStore()
const router = useRouter()
const stack = useTemplateRef<HTMLDivElement>('stack')

// The kit starts its toasts this far down the screen.
const sizes = new ResizeObserver(() => {
  document.documentElement.style.setProperty(
    '--kit-toast-inset-top',
    `${stack.value?.offsetHeight ?? 0}px`,
  )
})
onMounted(() => {
  if (stack.value) {
    sizes.observe(stack.value)
  }
})
onBeforeUnmount(() => sizes.disconnect())

/** Follows an alert's action and dismisses it - acting on it is the point. */
function follow(a: UiAlert): void {
  ui.dismissAlert(a.id)
  if (a.action) {
    void router.push(a.action.to)
  }
}
</script>

<template>
  <div ref="stack" class="sticky-alerts">
    <KitAlert v-for="a in ui.alerts" :key="a.id" live :title="a.title" class="sticky-alerts__alert">
      <template #icon><font-awesome-icon :icon="['fas', a.icon ?? 'lock-open']" /></template>
      {{ a.message }}
      <template #actions>
        <KitButton v-if="a.action" variant="primary" size="small" @click="follow(a)">
          {{ a.action.label }}
        </KitButton>
        <KitButton size="small" @click="ui.dismissAlert(a.id)">Dismiss</KitButton>
      </template>
    </KitAlert>
  </div>
</template>
