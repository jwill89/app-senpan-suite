<script setup lang="ts">
/**
 * Admin garapon create/edit form, in the groups every system's form keeps (docs/admin-ui.md):
 * what it is, how its links draw, and the prizes in the drum.
 *
 * A prize's draw weight is relative to the others', so they need not total 100: the chance
 * beside each is worked out as they change.
 *
 * Hosted by the Garapon manager (GaraponTab): it emits `saved` on a successful save and
 * `cancel` to go back.
 */
import { computed, onMounted, useId } from 'vue'
import {
  KitButton,
  KitColorField,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitRadioGroup,
  KitSelect,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import { DEFAULT_BALL_COLOR, useGaraponsStore } from '@/stores/garapons'
import { rateTotal, ratePct } from '@/lib/garapon'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const garapons = useGaraponsStore()

onMounted(() => garapons.loadStampRallyOptions())

const form = computed(() => garapons.garaponForm)

/** The open rallies, and the one already linked, which may have closed since. */
const rallies = computed<{ value: number | ''; label: string }[]>(() => [
  { value: '', label: 'Not linked to a rally' },
  ...garapons.stampRallyOptions.map((r) => ({
    value: r.id,
    label: r.status === 'closed' ? `${r.title} (closed)` : r.title,
  })),
])
const linkedRally = computed(() =>
  garapons.stampRallyOptions.find((r) => r.id === form.value?.stampRallyId),
)

const problems = computed(() => ({
  title: form.value?.title.trim() ? '' : 'Give the garapon a title.',
  stampRallyId:
    linkedRally.value?.status === 'closed' ? 'This rally has closed: pick another, or none.' : '',
  prizes: form.value?.prizes.some((p) => p.isGrand && p.name.trim())
    ? ''
    : 'Give the grand prize a name.',
}))

const prizesProblem = useId()
const total = computed(() => rateTotal(form.value?.prizes ?? []))

async function save(): Promise<void> {
  if (await garapons.saveGarapon()) {
    emit('saved')
  }
}

function cancel(): void {
  garapons.cancelGaraponForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Garapon' : 'New Garapon'"
    :icon="['fad', 'ferris-wheel']"
    :form="form"
    save-label="Save Garapon"
    :saving="garapons.savingGarapon"
    :problems="problems"
    @save="save"
    @cancel="cancel"
  >
    <FormSection title="Basics">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Title" required :error="shown.title">
            <KitTextField v-bind="field" v-model="form.title" autocomplete="off" />
          </KitFormField>
          <KitFormField v-slot="field" label="Description" group>
            <MarkdownEditor
              v-bind="field"
              v-model="form.details"
              placeholder="What the garapon is for, and what it gives away"
            />
          </KitFormField>
        </div>
        <FieldGroup label="Image" hint="The grand prize, shown on the drawing page.">
          <ImagePicker v-model="form.grandPrizeImage" />
        </FieldGroup>
      </div>
    </FormSection>

    <FormSection title="Draws">
      <div class="form-columns">
        <KitFormField
          v-slot="field"
          label="Stamp Rally"
          hint="Each drawing link then comes with a stamp card, and each card someone signs up for with a drawing link."
          :error="shown.stampRallyId"
        >
          <KitSelect
            v-bind="field"
            :model-value="form.stampRallyId ?? ''"
            :options="rallies"
            @update:model-value="form.stampRallyId = $event === '' ? null : $event"
          />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Draws Per Link"
          hint="What a link carries, unless you give one more or fewer."
        >
          <KitNumberField
            v-bind="field"
            :model-value="form.defaultDraws"
            :min="1"
            @update:model-value="form.defaultDraws = $event ?? 1"
          />
        </KitFormField>
      </div>
    </FormSection>

    <FormSection
      title="Prizes"
      description="A prize's draw weight is how often it comes up against the others. They need not add up to 100."
    >
      <div class="record-rows">
        <div
          v-for="(prize, i) in form.prizes"
          :key="prize._uid"
          class="record-row record-row--prize"
          role="group"
          :aria-label="`Prize ${i + 1}`"
        >
          <KitFormField v-slot="field" label="Prize Name">
            <KitTextField
              v-bind="field"
              v-model="prize.name"
              autocomplete="off"
              :invalid="prize.isGrand && !!shown.prizes"
              :described-by="prize.isGrand && shown.prizes ? prizesProblem : undefined"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Ball Color">
            <KitColorField
              v-bind="field"
              :model-value="prize.ballColor"
              @update:model-value="prize.ballColor = $event || DEFAULT_BALL_COLOR"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Draw Weight">
            <KitNumberField
              v-bind="field"
              :model-value="prize.rate"
              :min="0"
              :format-options="{ maximumFractionDigits: 4 }"
              @update:model-value="prize.rate = $event ?? 0"
            />
          </KitFormField>
          <span class="record-row-note">{{ ratePct(prize.rate, total) }} chance</span>
          <KitRadioGroup
            aria-label="The grand prize"
            :model-value="prize.isGrand ? 'grand' : null"
            :options="[{ value: 'grand', label: 'Grand prize' }]"
            @update:model-value="garapons.setGrandPrize(i)"
          />
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Remove prize ${i + 1}`"
            :disabled="form.prizes.length <= 1"
            @click="garapons.removePrizeRow(i)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </div>
      </div>
      <p v-if="shown.prizes" :id="prizesProblem" class="record-rows-problem">{{ shown.prizes }}</p>
      <div>
        <KitButton variant="success" size="small" @click="garapons.addPrizeRow()">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
          Add Prize
        </KitButton>
      </div>
    </FormSection>
  </RecordForm>
</template>
