<script setup lang="ts">
/**
 * Where a secret link that opens nothing sends the browser: the server opens a form's
 * link (/f/...) or an upload link (/u/...) and, when it can't, sends it here with the
 * reason as `error` (backend/internal/server/links.go).
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'

type Reason = 'invalid' | 'busy' | 'failed'

const reasons: Record<Reason, { heading: string; icon: string; text: string }> = {
  invalid: {
    heading: 'Link Not Valid',
    icon: 'link',
    text: 'This link doesn’t open anything. It may have been replaced or turned off, or only part of it was copied. Ask whoever sent it for a new one.',
  },
  busy: {
    heading: 'Too Many Tries',
    icon: 'clock',
    text: 'Too many links that don’t open anything were tried from this address. Wait ten minutes, then open the link again.',
  },
  failed: {
    heading: 'Link Didn’t Open',
    icon: 'triangle-exclamation',
    text: 'Something went wrong opening this link. Try it again in a moment.',
  },
}

const route = useRoute()
const reason = computed(() => {
  const error = route.query.error
  return reasons[error === 'busy' || error === 'failed' ? error : 'invalid']
})
</script>

<template>
  <div class="topbar">
    <span></span>
    <h2>{{ reason.heading }}</h2>
    <span></span>
  </div>
  <div class="tab-body">
    <p class="page-message text-muted">
      <font-awesome-icon :icon="['fad', reason.icon]" /> {{ reason.text }}
    </p>
  </div>
</template>
