<script setup lang="ts">
/**
 * Admin Ema plaque board create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what it is and the festival it belongs to, the ways it offers to make
 * a plaque, each followed by what it needs once it is on, and the days plaques are taken on,
 * each with the Discord webhook its plaques post to.
 *
 * Hosted by the Ema manager (EmaPlaquesTab): it emits `saved` on a successful save and
 * `cancel` to go back.
 */
import { computed, useId } from 'vue'
import {
  KitButton,
  KitDatePicker,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import { useEmaStore } from '@/stores/ema'
import type { EmaWindowForm } from '@/types/api'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const ema = useEmaStore()

const form = computed(() => ema.boardForm)

/** Whether a day ends no later than it starts. Both are UTC text of one shape. */
function backwards(w: EmaWindowForm): boolean {
  return !!w.startAt && !!w.endAt && Date.parse(w.endAt) <= Date.parse(w.startAt)
}

const problems = computed(() => {
  const board = form.value
  const days = board?.windows ?? []
  return {
    title: board?.title.trim() ? '' : 'Give the board a title.',
    festival: board?.festivalMapId ? '' : 'Pick the festival it belongs to.',
    template:
      !board?.templateImage && (board?.allowSelf || board?.allowSite)
        ? 'Pick the blank plaque people design on.'
        : '',
    ways:
      board?.allowSelf || board?.allowSite || board?.allowArtist
        ? ''
        : 'Turn on at least one way to make a plaque.',
    windows: days.some((w) => !w.startAt || !w.endAt)
      ? 'Give each day a start and an end.'
      : days.some(backwards)
        ? 'Each day has to end after it starts.'
        : '',
  }
})
const windowsProblem = useId()

function setOccupant(id: number | null): void {
  if (form.value) {
    form.value.occupantId = id
  }
}

/** What the day is called where it has no label of its own, as the server names it. */
function dayName(w: EmaWindowForm, i: number): string {
  return w.label.trim() || `Day ${i + 1}`
}

async function save(): Promise<void> {
  if (await ema.saveBoard()) {
    emit('saved')
  }
}

function cancel(): void {
  ema.cancelBoardForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Plaque Board' : 'New Plaque Board'"
    :icon="['fad', 'torii-gate']"
    :form="form"
    save-label="Save Board"
    :saving="ema.saving"
    :problems="problems"
    @save="save"
    @cancel="cancel"
  >
    <FormSection title="Basics">
      <KitFormField v-slot="field" label="Title" required :error="shown.title">
        <KitTextField v-bind="field" v-model="form.title" :maxlength="200" autocomplete="off" />
      </KitFormField>
      <FestivalStallPicker
        :maps="ema.festivals"
        :stalls="ema.mapStalls"
        :festival-map-id="form.festivalMapId"
        :occupant-id="form.occupantId"
        festival-required
        :festival-error="shown.festival"
        festival-help="Shows the board on that festival's page. A festival has one board."
        stall-help="The stall's panel on the map shows the board while it is open."
        @update:festival-map-id="ema.setFestival($event)"
        @update:occupant-id="setOccupant"
      />
      <FieldGroup
        label="Plaque Template"
        hint="The blank plaque everyone starts from. A transparent PNG works best."
        :error="shown.template"
      >
        <ImagePicker v-model="form.templateImage" />
      </FieldGroup>
    </FormSection>

    <!-- The ways offered, each followed by what it needs once it is on. -->
    <FormSection
      title="Ways to Make a Plaque"
      description="Each person gets one plaque a day, whichever way they make it."
    >
      <p v-if="shown.ways" class="record-rows-problem" tabindex="-1" data-missing>
        {{ shown.ways }}
      </p>
      <OptionRow
        v-model="form.allowSelf"
        label="Design it yourself"
        hint="People download the template and post their plaque in Discord."
      />
      <div v-if="form.allowSelf" class="option-fields">
        <KitFormField
          v-slot="field"
          label="Discord Link"
          hint="The channel or invite their plaques are posted to."
        >
          <KitTextField
            v-bind="field"
            v-model="form.discordLink"
            type="url"
            placeholder="https://discord.com/channels/..."
            autocomplete="off"
          />
        </KitFormField>
        <KitFormField v-slot="field" label="Instructions" group>
          <MarkdownEditor
            v-bind="field"
            v-model="form.instructions"
            placeholder="How to decorate the template, and where to post it"
          />
        </KitFormField>
      </div>
      <OptionRow
        v-model="form.allowSite"
        label="Design it on the site"
        hint="Staff approve each plaque, then it posts for them."
      />
      <OptionRow
        v-model="form.allowArtist"
        label="Ask the artist to make it"
        hint="People send a request, which the artist draws from."
      />
      <div v-if="form.allowArtist" class="option-fields">
        <KitFormField v-slot="field" label="Artist" hint="Named to visitors. Empty: Tara.">
          <KitTextField
            v-bind="field"
            v-model="form.artistName"
            placeholder="Tara"
            autocomplete="off"
          />
        </KitFormField>
      </div>
    </FormSection>

    <FormSection
      title="Days"
      description="When plaques are taken, usually one for each day of the festival. Days can't overlap."
    >
      <div class="record-rows">
        <div
          v-for="(w, i) in form.windows"
          :key="w._uid"
          class="form-box record-row record-row--day"
          role="group"
          :aria-label="dayName(w, i)"
        >
          <KitFormField v-slot="field" label="Label">
            <KitTextField
              v-bind="field"
              v-model="w.label"
              :maxlength="100"
              :placeholder="`Day ${i + 1}`"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Starts" group>
            <KitDatePicker
              v-bind="field"
              v-model="w.startAt"
              time
              :invalid="!!shown.windows && (!w.startAt || backwards(w))"
              :described-by="shown.windows ? windowsProblem : undefined"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Ends" group>
            <KitDatePicker
              v-bind="field"
              v-model="w.endAt"
              time
              :invalid="!!shown.windows && (!w.endAt || backwards(w))"
              :described-by="shown.windows ? windowsProblem : undefined"
            />
          </KitFormField>
          <KitFormField
            v-slot="field"
            class="record-row-wide"
            label="Discord Webhook"
            hint="The channel the day's plaques are posted to."
          >
            <KitTextField
              v-bind="field"
              v-model="w.webhookUrl"
              type="url"
              :maxlength="500"
              placeholder="https://discord.com/api/webhooks/..."
              autocomplete="off"
            />
          </KitFormField>
          <div class="record-row-end">
            <KitFormField
              v-if="form.allowArtist"
              v-slot="field"
              label="Most Artist Requests"
              :hint="
                w.artistCount ? `${w.artistCount} asked so far. 0: no limit.` : '0 for no limit.'
              "
            >
              <KitNumberField
                v-bind="field"
                :model-value="w.artistLimit"
                :min="0"
                :max="1000"
                @update:model-value="w.artistLimit = $event ?? 0"
              />
            </KitFormField>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Remove ${dayName(w, i)}`"
              :disabled="form.windows.length <= 1"
              @click="ema.removeWindow(i)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
        </div>
      </div>
      <p v-if="shown.windows" :id="windowsProblem" class="record-rows-problem">
        {{ shown.windows }}
      </p>
      <div>
        <KitButton variant="success" size="small" @click="ema.addWindow()">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
          Add Day
        </KitButton>
      </div>
    </FormSection>
  </RecordForm>
</template>
