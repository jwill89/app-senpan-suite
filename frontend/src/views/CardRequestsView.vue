<script setup lang="ts">
/**
 * Public Personal Card Requests page. A player builds a bingo card from scratch
 * (or "Generate Random"), picks a 6-character card ID and their character/world,
 * and submits it for staff approval. The form validates the card client-side
 * (mirroring the backend) and blocks submission until it's a valid card; the
 * server additionally rejects a taken ID or a duplicate board with a clear message.
 */
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import {
  KitAlert,
  KitButton,
  KitFormField,
  KitTextField,
  KitTurnstileWidget,
} from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import BingoCardEditor from '@/components/common/BingoCardEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import { useCardRequestsStore } from '@/stores/cardRequests'
import { useAppStore } from '@/stores/app'
import { api, unwrap } from '@/api/client'

const router = useRouter()
const cr = useCardRequestsStore()
const app = useAppStore()

// Cloudflare Turnstile bot check (empty site key = disabled).
const turnstileSiteKey = ref('')
const turnstile = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('turnstile')

/** Ties each field caption to its input. */

onMounted(async () => {
  cr.reset()
  try {
    turnstileSiteKey.value = (await unwrap(api.GET('/config'))).turnstileSiteKey
  } catch {
    turnstileSiteKey.value = ''
  }
})

const cost = computed(() => {
  const n = app.settings.customCardCost
  return Number.isFinite(n) ? n : 0
})

const validationMessage = computed(() => cr.validate())
// Only surface the inline hint once the player has started filling the form, so a
// pristine page doesn't open with a red error.
const touched = computed(
  () =>
    !!(cr.characterName || cr.world || cr.cardId) || cr.board.some((r) => r.some((n) => n !== 0)),
)

function onCardIdInput(typed: string): void {
  cr.cardId = typed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)
}

async function submit(): Promise<void> {
  await cr.submit()
  // On failure the (single-use) token was cleared - re-issue a fresh one.
  if (!cr.result) {
    turnstile.value?.reset()
  }
}

function back(): void {
  void router.push({ name: 'home' })
}
</script>

<template>
  <div>
    <PageBar title="Personal Card Request" back="Back" @back="back" />
    <div class="tab-body card-request-body">
      <!-- Success state -->
      <div v-if="cr.result" class="request-result">
        <h2 class="mb-8">
          <font-awesome-icon :icon="['fad', 'circle-check']" /> Request submitted!
        </h2>
        <p>
          Your custom card <strong class="code-highlight">{{ cr.result.id }}</strong> is now
          <strong>pending staff approval</strong>. Once it's approved (and paid for), it becomes
          playable on regular bingo nights.
        </p>
        <KitButton class="mt-12" @click="cr.reset()"> Request another card </KitButton>
      </div>

      <!-- Request form -->
      <template v-else>
        <div class="request-terms mb-16">
          <p>
            Design your own bingo card below. <strong>Senpan staff must approve</strong> each custom
            card, and it costs <strong>{{ cost.toLocaleString() }} gil</strong>.
          </p>
          <p class="text-muted text-sm">
            A custom card lasts until the end of the calendar year and can be used on any regular
            (non-event) bingo night.
          </p>
        </div>

        <div class="card-request-form form-stack">
          <KitFormField v-slot="field" label="Character Name">
            <KitTextField
              v-bind="field"
              v-model="cr.characterName"
              placeholder="Character Name"
              maxlength="60"
            />
          </KitFormField>

          <WorldPicker v-model="cr.world" />

          <KitFormField
            v-slot="field"
            label="Custom Card ID"
            hint="6 letters or numbers - your card's join code."
          >
            <KitTextField
              v-bind="field"
              :model-value="cr.cardId"
              placeholder="ABC123"
              maxlength="6"
              autocapitalize="characters"
              autocomplete="off"
              spellcheck="false"
              @update:model-value="onCardIdInput"
            />
          </KitFormField>

          <FieldGroup
            label="Your Card"
            hint="Enter a number in each cell (B 1-15, I 16-30, N 31-45, G 46-60, O 61-75), or use “Generate Random” and tweak from there. The center is a free space."
          >
            <div class="card-editor-wrap">
              <BingoCardEditor v-model="cr.board" />
            </div>
          </FieldGroup>

          <!-- What is still wrong, above the bot check. -->
          <KitAlert v-if="touched && validationMessage" tone="error" live>
            {{ validationMessage }}
          </KitAlert>

          <!-- Cloudflare Turnstile bot check (only when a site key is configured). -->
          <div v-if="turnstileSiteKey" class="turnstile-row">
            <KitTurnstileWidget
              ref="turnstile"
              v-model="cr.turnstileToken"
              :site-key="turnstileSiteKey"
            />
          </div>

          <KitButton
            variant="success"
            class="card-request-submit"
            :loading="cr.submitting"
            :disabled="
              cr.submitting || !!validationMessage || (!!turnstileSiteKey && !cr.turnstileToken)
            "
            @click="submit"
          >
            Submit Request
          </KitButton>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.card-request-body {
  max-width: 560px;
  margin: 0 auto;
}

/* Short intro / terms note above the form. */
.request-terms {
  background: var(--panel-raised-bg);
  border-radius: var(--radius, 8px);
  padding: 12px 16px;
}

/* Panel background around the whole form. */
.card-request-form {
  background: var(--panel-bg);
  border: 1px solid var(--control-border);
  border-radius: var(--radius, 8px);
  padding: 20px;
}

/* Group + center the bingo card editor in a raised sub-panel. */
.card-editor-wrap {
  background: var(--panel-raised-bg);
  border-radius: var(--radius, 8px);
  padding: 16px;
}

.card-request-submit {
  width: 100%;
}

/* Success confirmation panel. */
.request-result {
  background: var(--panel-bg);
  border: 2px solid var(--success);
  border-radius: var(--radius, 8px);
  padding: 20px;
  text-align: center;
}
</style>
