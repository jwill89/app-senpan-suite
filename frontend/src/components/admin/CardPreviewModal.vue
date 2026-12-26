<script setup lang="ts">
/**
 * A card opened from the Cards list: its board, whose it is and a note, both edited in
 * place, and buttons that copy its ID or its page's address. Saving sends only what was
 * changed here, so a field left alone keeps whatever another admin saves meanwhile.
 */
import { reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { KitButton, KitDialog, KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import BingoBoard from '@/components/common/BingoBoard.vue'
import { useCardsStore, type CardField } from '@/stores/cards'
import { useUiStore } from '@/stores/ui'

const cards = useCardsStore()
const ui = useUiStore()
const router = useRouter()

const FIELDS: CardField[] = ['playerName', 'details']
const draft = reactive<Record<CardField, string>>({ playerName: '', details: '' })
const saving = ref(false)

// The fields follow the card, but for one with something typed in it.
watch(
  () => cards.previewCard,
  (card, was) => {
    for (const field of card ? FIELDS : []) {
      if (was?.id !== card?.id || draft[field] === (was?.[field] ?? '')) {
        draft[field] = card?.[field] ?? ''
      }
    }
  },
  { immediate: true },
)

async function save(): Promise<void> {
  const card = cards.previewCard
  if (!card || saving.value) {
    return
  }
  const changes: Partial<Record<CardField, string>> = {}
  for (const field of FIELDS) {
    if (draft[field].trim() !== card[field]) {
      changes[field] = draft[field].trim()
    }
  }
  saving.value = true
  const saved = await cards.savePreviewCard(changes)
  saving.value = false
  if (saved) {
    cards.closePreview()
  }
}

/** Copies the card's full playable URL (origin + /play/:cardId) to clipboard. */
function copyCardUrl(id: string): void {
  const href = router.resolve({ name: 'player', params: { cardId: id } }).href
  ui.copyToClipboard(window.location.origin + href)
}
</script>

<template>
  <KitDialog
    v-if="cards.previewCard"
    open
    :title="`Card ${cards.previewCard.id}`"
    submit-label="Save"
    :busy="saving"
    @submit="save"
    @update:open="cards.closePreview()"
  >
    <div class="flex-center">
      <BingoBoard :board="cards.previewCard.boardData" mode="preview" preview />
    </div>
    <KitFormField v-slot="field" label="Player Name">
      <KitTextField v-bind="field" v-model="draft.playerName" maxlength="100" autocomplete="off" />
    </KitFormField>
    <KitFormField v-slot="field" label="Details" hint="A note for staff.">
      <KitTextField v-bind="field" v-model="draft.details" maxlength="1000" autocomplete="off" />
    </KitFormField>

    <template #footer-start>
      <KitButton @click="ui.copyToClipboard(cards.previewCard.id)">
        <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template>
        Copy ID
      </KitButton>
      <KitButton @click="copyCardUrl(cards.previewCard.id)">
        <template #icon><font-awesome-icon :icon="['fas', 'link']" /></template>
        Copy URL
      </KitButton>
    </template>
  </KitDialog>
</template>
