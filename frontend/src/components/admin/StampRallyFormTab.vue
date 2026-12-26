<script setup lang="ts">
/**
 * Admin Stamp Rally create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what it is and its card, its dates and festival, then the stamps and
 * prizes placed on the card, what finishes one, and what a finished one is told.
 *
 * Stamps and prizes are placed by dragging them on the card, or by the numbers under it,
 * which reach everything a drag does from the keyboard. The one picked is set up in the
 * panel beside the card.
 *
 * A rally filed under a festival names one of its stalls for each stamp instead of a bare
 * affiliate, so the festival's map can mark the stalls that are part of the rally and the
 * stamp log records each by the name it carries there.
 *
 * Hosted by the Stamp Rally manager (StampRalliesTab): it emits `saved` on a successful
 * save and `cancel` to go back.
 */
import { computed, onMounted, ref, watch } from 'vue'
import {
  KitButton,
  KitDatePicker,
  KitFormField,
  KitNumberField,
  KitSegmentedControl,
  KitSelect,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import PlacementEditor, { type PlaceItem } from './PlacementEditor.vue'
import { toStampCount, useStampRalliesStore } from '@/stores/stampRallies'
import { occupantListLabel, stallCaption } from '@/lib/festivalmap'
import { STAMP_TYPES, stampTypeLabel } from '@/lib/stampcard'
import type { RallyCompletionMode, StampRallyStampForm, StampType } from '@/types/api'
import type { Placement } from '@/api/client'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const store = useStampRalliesStore()

onMounted(() => store.loadFormSources())

const form = computed(() => store.rallyForm)

const problems = computed(() => ({
  title: form.value?.title.trim() ? '' : 'Give the rally a title.',
  required:
    form.value?.completionMode === 'counts' &&
    form.value.requiredFood + form.value.requiredGame === 0
      ? 'Ask for at least one stamp of either type.'
      : '',
}))

// -- Placing stamps and prizes ------------------------------------------------

/** Combined stamp + prize items for the placement editor (empty image -> placeholder). */
const items = computed<PlaceItem[]>(() => {
  const f = form.value
  if (!f) {
    return []
  }
  const stamps = f.stamps.map((s, i) => ({
    key: `s${i}`,
    label: `${stampTypeLabel(s.stampType)} ${i + 1}`,
    image: s.image || f.notStampedImage,
    placement: s.placement,
    kind: 'stamp' as const,
  }))
  const prizes = f.prizes.map((p, i) => ({
    key: `p${i}`,
    label: p.name || `Prize ${i + 1}`,
    image: p.image || f.notStampedImage,
    placement: p.placement,
    kind: 'prize' as const,
  }))
  return [...stamps, ...prizes]
})
/** The one being set up; the first as the form opens, so its settings are in sight. */
const selectedKey = ref<string | null>(items.value[0]?.key ?? null)

/** The stamp or prize picked on the card. */
const selected = computed(() => {
  const f = form.value
  const k = selectedKey.value
  if (!f || !k) {
    return null
  }
  const index = Number(k.slice(1))
  if (k.startsWith('s')) {
    const stamp = f.stamps[index]
    return stamp ? { kind: 'stamp' as const, index, stamp, placement: stamp.placement } : null
  }
  const prize = f.prizes[index]
  return prize ? { kind: 'prize' as const, index, prize, placement: prize.placement } : null
})
const selectedName = computed(() =>
  selected.value?.kind === 'stamp'
    ? `${stampTypeLabel(selected.value.stamp.stampType)} ${selected.value.index + 1}`
    : `Prize ${(selected.value?.index ?? 0) + 1}`,
)

/** Puts a stamp or prize where the editor left it. */
function place(key: string, placement: Placement): void {
  const f = form.value
  const index = Number(key.slice(1))
  const target = key.startsWith('s') ? f?.stamps[index] : f?.prizes[index]
  if (target) {
    Object.assign(target.placement, placement)
  }
}

/** The smallest a stamp or prize goes, in percent of the card, as when dragged. */
const SMALLEST = 3

/**
 * Where the one picked sits, in numbers: each held to what keeps it on the card, as a drag
 * is. A turn past a full one is the angle it comes to.
 */
const numbers = computed(() => {
  const p = selected.value?.placement
  return p
    ? ([
        { key: 'x', label: 'From Left (%)', value: p.x, min: 0, max: 100 - p.width },
        { key: 'y', label: 'From Top (%)', value: p.y, min: 0, max: 100 - p.height },
        { key: 'width', label: 'Width (%)', value: p.width, min: SMALLEST, max: 100 - p.x },
        { key: 'height', label: 'Height (%)', value: p.height, min: SMALLEST, max: 100 - p.y },
        {
          key: 'rotation',
          label: 'Turned (degrees)',
          value: ((p.rotation % 360) + 360) % 360,
          min: 0,
          max: 359,
        },
      ] as const)
    : []
})

function setNumber(key: keyof Placement, value: number | undefined): void {
  if (selected.value && value !== undefined) {
    selected.value.placement[key] = value
  }
}

function addStamp(type: StampType): void {
  store.addStamp(type)
  selectedKey.value = `s${(form.value?.stamps.length ?? 1) - 1}`
}
function addPrize(): void {
  store.addPrize()
  selectedKey.value = `p${(form.value?.prizes.length ?? 1) - 1}`
}
function removeSelected(): void {
  const sel = selected.value
  if (!sel) {
    return
  }
  if (sel.kind === 'stamp') {
    store.removeStamp(sel.index)
  } else {
    store.removePrize(sel.index)
  }
  selectedKey.value = items.value[0]?.key ?? null
}

// -- A stamp's stall ----------------------------------------------------------
/**
 * Whether this rally names a festival's stalls instead of bare affiliates. Read off the
 * form rather than off the loaded stalls, which are momentarily empty while a newly picked
 * festival's are fetched.
 */
const inFestival = computed(() => form.value?.festivalMapId != null)

/** What a stamp's stall can be: one of the festival's, or an affiliate, '' for none. */
const stalls = computed<{ value: number | ''; label: string }[]>(() =>
  inFestival.value
    ? [
        { value: '', label: 'Pick a stall' },
        ...store.mapStalls.map((o) => ({
          value: o.id,
          label: `${occupantListLabel(o)} (${stallCaption(o) || 'Other'})`,
        })),
      ]
    : [
        { value: '', label: 'Senpan Tea House' },
        ...store.affiliates.map((a) => ({ value: a.id, label: a.name })),
      ],
)

function stallOf(stamp: StampRallyStampForm): number | '' {
  return (inFestival.value ? stamp.occupantId : stamp.affiliateId) ?? ''
}

function setStall(index: number, value: number | ''): void {
  const id = value === '' ? null : value
  if (inFestival.value) {
    store.setStampStall(index, id)
    return
  }
  const stamp = form.value?.stamps[index]
  if (stamp) {
    stamp.affiliateId = id
  }
}

// -- What finishes a card -----------------------------------------------------
const COMPLETION: { value: RallyCompletionMode; label: string; help: string }[] = [
  { value: 'all', label: 'Every Stamp', help: 'A card is complete with every stamp on it.' },
  {
    value: 'counts',
    label: 'Some of Each Type',
    help: 'A card is complete with this many of each, and the rest of the stalls are optional.',
  },
]
const completionHelp = computed(
  () => COMPLETION.find((c) => c.value === form.value?.completionMode)?.help,
)

/** How many stamps of each type the card carries, the most completion can ask for. */
const foodCount = computed(
  () => form.value?.stamps.filter((s) => s.stampType !== 'game').length ?? 0,
)
const gameCount = computed(
  () => form.value?.stamps.filter((s) => s.stampType === 'game').length ?? 0,
)

// Removing stamps (or switching one between food and game) lowers what can be asked for,
// so what is asked settles to it instead of showing a number the save would reduce.
watch([foodCount, gameCount], () => {
  const f = form.value
  if (f) {
    f.requiredFood = Math.min(foodCount.value, toStampCount(f.requiredFood))
    f.requiredGame = Math.min(gameCount.value, toStampCount(f.requiredGame))
  }
})

/**
 * Asking for some of each type starts from every stamp on the card, so it never starts by
 * asking for none, which would finish a card at its first stamp (and is refused on save).
 */
function setCompletion(mode: RallyCompletionMode): void {
  const f = form.value
  if (!f) {
    return
  }
  f.completionMode = mode
  if (mode === 'counts' && f.requiredFood + f.requiredGame === 0) {
    f.requiredFood = foodCount.value
    f.requiredGame = gameCount.value
  }
}

async function save(): Promise<void> {
  if (await store.saveRally()) {
    emit('saved')
  }
}

function cancel(): void {
  store.cancelRallyForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Stamp Rally' : 'New Stamp Rally'"
    :icon="['fad', 'stamp']"
    :form="form"
    save-label="Save Stamp Rally"
    :saving="store.savingRally"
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
              placeholder="What the rally is for, and where to start"
            />
          </KitFormField>
        </div>
        <FieldGroup
          label="Image"
          hint="The whole card as designed: its frame, its empty slots and its stalls' names."
        >
          <ImagePicker v-model="form.cardImage" />
        </FieldGroup>
      </div>
    </FormSection>

    <FormSection title="Dates" half>
      <KitFormField v-slot="field" label="Opens" hint="Empty: open as soon as it is saved." group>
        <KitDatePicker v-bind="field" v-model="form.availableFrom" time />
      </KitFormField>
      <KitFormField v-slot="field" label="Closes" hint="Empty: open until you close it." group>
        <KitDatePicker v-bind="field" v-model="form.availableTo" time />
      </KitFormField>
    </FormSection>

    <FormSection title="Festival" half>
      <FestivalStallPicker
        :maps="store.festivalMaps"
        :festival-map-id="form.festivalMapId"
        festival-help="Each stamp then names one of its stalls, and the festival's map marks them."
        @update:festival-map-id="store.setFestivalMap($event)"
      />
      <OptionRow
        v-model="form.publicSignup"
        label="Public sign-up"
        hint="Listed publicly, where anyone can take a card. Off: staff hand them out."
      />
    </FormSection>

    <FormSection title="Stamps and Prizes">
      <div class="flex-toolbar">
        <KitButton variant="success" size="small" @click="addStamp('food')">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
          Add Food Stamp
        </KitButton>
        <KitButton variant="success" size="small" @click="addStamp('game')">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
          Add Game Stamp
        </KitButton>
        <KitButton variant="success" size="small" @click="addPrize">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
          Add Prize
        </KitButton>
      </div>

      <div class="form-arranger">
        <PlacementEditor
          :card-image="form.cardImage"
          :items="items"
          :selected-key="selectedKey"
          @select="selectedKey = $event"
          @update="place"
        />

        <!-- The one picked on the card. -->
        <div
          v-if="selected"
          class="form-arranger-what form-stack"
          role="group"
          :aria-label="selectedName"
        >
          <div class="flex-between">
            <h4 class="section-heading m-0">
              <font-awesome-icon :icon="['fad', selected.kind === 'prize' ? 'gift' : 'stamp']" />
              {{ selectedName }}
            </h4>
            <KitButton variant="danger" size="small" @click="removeSelected">
              <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
              Remove
            </KitButton>
          </div>

          <template v-if="selected.kind === 'stamp'">
            <KitFormField
              v-slot="field"
              label="Stall"
              :hint="
                inFestival
                  ? 'Picking one takes its affiliate, and the type of stamp it offers.'
                  : 'What the stamp log calls it.'
              "
            >
              <KitSelect
                v-bind="field"
                :model-value="stallOf(selected.stamp)"
                :options="stalls"
                @update:model-value="setStall(selected.index, $event)"
              />
            </KitFormField>
            <KitFormField
              v-slot="field"
              label="Password"
              hint="What collects the stamp, in upper or lower case."
            >
              <KitTextField v-bind="field" v-model="selected.stamp.password" autocomplete="off" />
            </KitFormField>
            <KitFormField v-slot="field" label="Stamp Type" group>
              <KitSegmentedControl
                v-bind="field"
                v-model="selected.stamp.stampType"
                :options="STAMP_TYPES"
              />
            </KitFormField>
            <FieldGroup label="Stamp Image">
              <ImagePicker v-model="selected.stamp.image" />
            </FieldGroup>
          </template>

          <template v-else>
            <KitFormField v-slot="field" label="Prize Name">
              <KitTextField v-bind="field" v-model="selected.prize.name" autocomplete="off" />
            </KitFormField>
            <FieldGroup label="Prize Image">
              <ImagePicker v-model="selected.prize.image" />
            </FieldGroup>
            <OptionRow
              v-model="selected.prize.requiresAllStamps"
              label="Requires all stamps"
              hint="Shown only on a card holding every stamp, even when a card is complete with fewer."
            />
          </template>
        </div>
        <p v-else class="form-arranger-what text-muted">
          Add a stamp or a prize, or pick one on the card, to set it up here.
        </p>

        <!-- Where it sits, and when it can be collected. -->
        <div v-if="selected" class="form-stack">
          <div
            class="form-line form-line--short"
            role="group"
            :aria-label="`Where ${selectedName} sits`"
          >
            <KitFormField
              v-for="number in numbers"
              :key="number.key"
              v-slot="field"
              :label="number.label"
            >
              <KitNumberField
                v-bind="field"
                :model-value="number.value"
                :min="number.min"
                :max="number.max"
                :format-options="{ maximumFractionDigits: 1 }"
                @update:model-value="setNumber(number.key, $event)"
              />
            </KitFormField>
          </div>
          <template v-if="selected.kind === 'stamp'">
            <div class="form-columns">
              <KitFormField v-slot="field" label="Stamp Opens" hint="Empty: with the rally." group>
                <KitDatePicker v-bind="field" v-model="selected.stamp.activeFrom" time />
              </KitFormField>
              <KitFormField v-slot="field" label="Stamp Closes" hint="Empty: with the rally." group>
                <KitDatePicker v-bind="field" v-model="selected.stamp.activeTo" time />
              </KitFormField>
            </div>
            <OptionRow
              v-model="selected.stamp.paused"
              label="Paused"
              hint="It can't be collected for now, even within its dates."
            />
          </template>
        </div>
      </div>
    </FormSection>

    <FormSection title="Completing a Card">
      <div class="form-columns">
        <KitFormField v-slot="field" label="Complete With" :hint="completionHelp" group>
          <KitSegmentedControl
            v-bind="field"
            :model-value="form.completionMode"
            :options="COMPLETION"
            @update:model-value="setCompletion"
          />
        </KitFormField>
        <div v-if="form.completionMode === 'counts'" class="form-line">
          <KitFormField
            v-slot="field"
            label="Food Stamps"
            :hint="`Of ${foodCount} on the card.`"
            :error="shown.required"
          >
            <KitNumberField
              v-bind="field"
              :model-value="form.requiredFood"
              :min="0"
              :max="foodCount"
              @update:model-value="form.requiredFood = $event ?? 0"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Game Stamps" :hint="`Of ${gameCount} on the card.`">
            <KitNumberField
              v-bind="field"
              :model-value="form.requiredGame"
              :min="0"
              :max="gameCount"
              @update:model-value="form.requiredGame = $event ?? 0"
            />
          </KitFormField>
        </div>
      </div>
    </FormSection>

    <FormSection title="Empty Slots">
      <FieldGroup
        label="Not-stamped Image"
        hint="Drawn over each stamp not collected yet. Leave it out where the card marks its own slots."
      >
        <ImagePicker v-model="form.notStampedImage" />
      </FieldGroup>
      <KitFormField
        v-if="form.notStampedImage"
        v-slot="field"
        label="Not-stamped Size (%)"
        hint="Of the card's width. Empty: as large as the smallest slot."
      >
        <KitNumberField
          v-bind="field"
          :model-value="form.placeholderSize || undefined"
          :min="0"
          :max="100"
          :format-options="{ maximumFractionDigits: 1 }"
          @update:model-value="form.placeholderSize = $event ?? 0"
        />
      </KitFormField>
    </FormSection>

    <FormSection
      title="Redeeming"
      description="Shown to a participant once their card is complete."
    >
      <KitFormField v-slot="field" label="Redeem Instructions" group>
        <MarkdownEditor
          v-bind="field"
          v-model="form.redeemInstructions"
          placeholder="How to claim the prizes"
        />
      </KitFormField>
      <FieldGroup label="Where to Redeem" hint="A screenshot of the place to go.">
        <ImagePicker v-model="form.redeemImage" />
      </FieldGroup>
    </FormSection>
  </RecordForm>
</template>
