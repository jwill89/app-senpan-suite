<script setup lang="ts">
/**
 * Admin Ema plaque board create/edit form: which festival it belongs to, the
 * blank plaque template, the do-it-yourself instructions and where those plaques
 * are posted, which of the three ways to write a plaque are offered, and the days
 * plaques are taken on - each with the Discord webhook its approved site plaques
 * post to.
 *
 * Hosted as a Back sub-page of the Ema manager (EmaPlaquesTab): it emits `saved`
 * with the board's id on a successful save, and `cancel` to go back.
 */
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import FormField from '@/components/common/ui/FormField.vue'
import FormRow from '@/components/common/ui/FormRow.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import { useEmaStore } from '@/stores/ema'
import type { EmaWindowForm } from '@/types/api'

const emit = defineEmits<{ saved: [id: number]; cancel: [] }>()
const ema = useEmaStore()

function setOccupant(id: number | null): void {
  if (ema.boardForm) {
    ema.boardForm.occupantId = id
  }
}

/** An empty box is no limit (0); anything else is a whole number of requests. */
function setArtistLimit(w: EmaWindowForm, value: string): void {
  w.artistLimit = Math.max(0, Math.trunc(Number(value) || 0))
}

async function save(): Promise<void> {
  const id = await ema.saveBoard()
  if (id) {
    emit('saved', id)
  }
}

function cancel(): void {
  ema.cancelBoardForm()
  emit('cancel')
}
</script>

<template>
  <AdminPanel>
    <SubPageHeader
      :icon="['fad', 'torii-gate']"
      :title="`${ema.boardForm?.id ? 'Edit' : 'New'} Plaque Board`"
      @back="cancel"
    />
    <template v-if="ema.boardForm">
      <FormSection title="Board">
        <FestivalStallPicker
          :maps="ema.festivals"
          :stalls="ema.mapStalls"
          :festival-map-id="ema.boardForm.festivalMapId"
          :occupant-id="ema.boardForm.occupantId"
          festival-required
          festival-help="The festival this board belongs to. Its plaques show on that festival's dashboard, and each festival has one board."
          stall-help="Optional. The stall where plaques are hung - its panel on the festival's map shows the board while it is open."
          @update:festival-map-id="ema.setFestival($event)"
          @update:occupant-id="setOccupant"
        />
        <FormField label="Title" help="Shown above the plaque options on the dashboard.">
          <input v-model="ema.boardForm.title" placeholder="Ema Plaques" aria-label="Board title" />
        </FormField>
        <FormField
          label="Plaque Template"
          help="The blank plaque everyone starts from: downloaded for the do-it-yourself option, and drawn on in the site's designer. A transparent PNG works best."
        >
          <ImagePicker v-model="ema.boardForm.templateImage" />
        </FormField>
      </FormSection>

      <!-- The ways offered, each followed by what it needs once it is ticked. -->
      <FormSection
        title="Ways to Write a Plaque"
        description="Each person gets one plaque per day, whichever way they make it."
      >
        <div class="ema-options">
          <label class="checkbox-inline">
            <input v-model="ema.boardForm.allowSelf" type="checkbox" />
            Design it yourself (download the template, post it in Discord)
          </label>
          <label class="checkbox-inline">
            <input v-model="ema.boardForm.allowSite" type="checkbox" />
            Design it on the site (staff approve it, then it posts for them)
          </label>
          <label class="checkbox-inline">
            <input v-model="ema.boardForm.allowArtist" type="checkbox" />
            Ask the artist to make it
          </label>
        </div>
        <FormField
          v-if="ema.boardForm.allowArtist"
          label="Artist"
          help="Who takes plaque requests. Shown on the request option."
        >
          <input v-model="ema.boardForm.artistName" placeholder="Tara" aria-label="Artist name" />
        </FormField>
        <template v-if="ema.boardForm.allowSelf">
          <FormField
            label="Do-It-Yourself Instructions"
            help="How to decorate the template and where to post it."
          >
            <MarkdownEditor
              v-model="ema.boardForm.instructions"
              min-height="100px"
              placeholder="Save the template, decorate it in Paint or Photoshop, and post it in the festival channel..."
            />
          </FormField>
          <FormField
            label="Discord Link"
            help="The channel or invite self-made plaques are posted to."
          >
            <input
              v-model="ema.boardForm.discordLink"
              type="url"
              placeholder="https://discord.com/channels/..."
              aria-label="Discord link"
            />
          </FormField>
        </template>
      </FormSection>

      <FormSection
        title="Days"
        description="When plaques are taken, usually one for each day of the festival. Days can't overlap. A plaque designed on the site posts to its day's webhook once approved. Artist Requests is the most requests the artist takes that day: leave it empty for no limit; once it's reached, nobody can pick that option for the day."
      >
        <ol class="stack stack--loose">
          <li v-for="(w, i) in ema.boardForm.windows" :key="w._uid">
            <FormSection :title="w.label.trim() || `Day ${i + 1}`" :level="5" class="subpanel">
              <FormRow>
                <FormField label="Label">
                  <input v-model="w.label" :placeholder="`Day ${i + 1}`" />
                </FormField>
                <FormField label="Starts">
                  <input v-model="w.startAt" type="datetime-local" />
                </FormField>
                <FormField label="Ends">
                  <input v-model="w.endAt" type="datetime-local" />
                </FormField>
              </FormRow>
              <div class="flex-row">
                <FormField label="Discord Webhook" class="flex-2 min-w-160">
                  <input
                    v-model="w.webhookUrl"
                    type="url"
                    placeholder="https://discord.com/api/webhooks/..."
                    autocomplete="off"
                  />
                </FormField>
                <FormField label="Artist Requests" class="flex-1 min-w-160">
                  <span class="ema-window-limit">
                    <input
                      :value="w.artistLimit || ''"
                      type="number"
                      min="0"
                      max="1000"
                      step="1"
                      placeholder="No limit"
                      :disabled="!ema.boardForm.allowArtist"
                      @input="setArtistLimit(w, ($event.target as HTMLInputElement).value)"
                    />
                    <span v-if="w.artistCount" class="text-xs text-muted nowrap">
                      {{ w.artistCount }} asked
                    </span>
                  </span>
                </FormField>
              </div>
              <FormActions align="end">
                <button
                  type="button"
                  class="btn-danger btn-sm"
                  :disabled="ema.boardForm.windows.length <= 1"
                  :aria-label="`Remove Day ${i + 1}`"
                  @click="ema.removeWindow(i)"
                >
                  <font-awesome-icon :icon="['fas', 'trash']" /> Remove Day
                </button>
              </FormActions>
            </FormSection>
          </li>
        </ol>
        <button type="button" class="btn-neutral btn-sm" @click="ema.addWindow()">
          <font-awesome-icon :icon="['fas', 'plus']" /> Add Day
        </button>
      </FormSection>

      <FormActions align="start">
        <button type="button" class="btn-neutral" :disabled="ema.saving" @click="cancel">
          Cancel
        </button>
        <button
          type="button"
          class="btn-confirm"
          :disabled="!ema.boardForm.festivalMapId || ema.saving"
          @click="save"
        >
          <LoadingSpinner v-if="ema.saving" label="Saving..." />
          <template v-else>Save Board</template>
        </button>
      </FormActions>
    </template>
  </AdminPanel>
</template>
