<script setup lang="ts">
/**
 * One stall of the festival map being edited: how it is drawn, then who stands in it, one box
 * for each business. A stall that changes hands between days has an occupant for each, with
 * its own hours.
 */
import { computed } from 'vue'
import {
  KitButton,
  KitColorField,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitSegmentedControl,
  KitSelect,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import EventTimesField from './EventTimesField.vue'
import { timesProblem } from '@/lib/eventTimes'
import { STALL_TYPES, stallCaption, stallTypeMeta } from '@/lib/festivalmap'
import { occupantNeeds, useFestivalMapsStore } from '@/stores/festivalMaps'
import type { FestivalStallOccupantForm, StallShape, StallType } from '@/types/api'

const props = defineProps<{
  /** Its place among the map's stalls. */
  index: number
  /** What the form calls it: its title, its affiliate or its number. */
  name: string
  /** Whether Save has been pressed, so what is missing shows. */
  tried: boolean
}>()
const emit = defineEmits<{ remove: [] }>()

const store = useFestivalMapsStore()
const stall = computed(() => store.mapForm?.stalls[props.index])

const SHAPES: { value: StallShape; label: string }[] = [
  { value: 'circle', label: 'Circle' },
  { value: 'rect', label: 'Rectangle' },
]
const affiliates = computed(() => store.affiliates.map((a) => ({ value: a.id, label: a.name })))

/** A whole angle from 0 to 359, however it was typed. */
function setRotation(degrees: number | undefined): void {
  if (stall.value) {
    stall.value.placement.rotation = ((Math.round(degrees ?? 0) % 360) + 360) % 360
  }
}

/**
 * The first occupant's offer re-shapes the stall, since the shape tells a visitor what kind
 * it is. Another day's occupant leaves it: a stall has one shape.
 */
function setOffer(occupant: FestivalStallOccupantForm, type: StallType): void {
  occupant.stallType = type
  if (occupant === stall.value?.occupants[0]) {
    stall.value.shape = stallTypeMeta(type).shape
  }
}

function occupantName(occupant: FestivalStallOccupantForm, i: number): string {
  const affiliate = store.affiliates.find((a) => a.id === occupant.affiliateId)?.name
  return occupant.title.trim() || affiliate || `Occupant ${i + 1}`
}

/** What is wrong with an occupant's field, once Save has been pressed. */
function problem(occupant: FestivalStallOccupantForm, field: 'affiliate' | 'title'): string {
  if (!props.tried || occupantNeeds(occupant) !== field) {
    return ''
  }
  return field === 'affiliate'
    ? 'Pick who runs it.'
    : 'Give it a title: the map has nothing else to call it.'
}
</script>

<template>
  <div v-if="stall" class="form-stack">
    <div class="form-box-head">
      <h3 class="section-heading m-0">
        <font-awesome-icon
          :icon="['fad', stallTypeMeta(stall.occupants[0]?.stallType ?? '').icon]"
        />
        {{ name }}
      </h3>
      <KitButton variant="danger" size="small" @click="emit('remove')">
        <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
        Remove Stall
      </KitButton>
    </div>

    <div class="stall-look">
      <KitFormField v-slot="field" label="Shape" group>
        <KitSegmentedControl v-bind="field" v-model="stall.shape" :options="SHAPES" />
      </KitFormField>
      <KitFormField v-slot="field" label="Rotation (degrees)" hint="Or drag the stall's handle.">
        <KitNumberField
          v-bind="field"
          :model-value="stall.placement.rotation"
          :min="0"
          :max="359"
          @update:model-value="setRotation"
        />
      </KitFormField>
      <KitFormField v-slot="field" class="stall-look-colors" label="Color">
        <KitColorField
          v-bind="field"
          v-model="stall.color"
          none-text="By its offer"
          clear-label="Color it by what it offers"
        />
      </KitFormField>
      <KitFormField v-slot="field" label="Label Color">
        <KitColorField
          v-bind="field"
          v-model="stall.textColor"
          none-text="White"
          clear-label="Make the label white"
        />
      </KitFormField>
      <KitFormField v-slot="field" label="Outline When Picked">
        <KitColorField
          v-bind="field"
          v-model="stall.selectionColor"
          none-text="Site highlight"
          clear-label="Outline it in the site's highlight"
        />
      </KitFormField>
    </div>

    <div
      v-for="(occupant, i) in stall.occupants"
      :key="occupant._uid"
      class="form-box form-stack"
      role="group"
      :aria-label="occupantName(occupant, i)"
    >
      <div class="form-box-head">
        <strong>
          {{ occupantName(occupant, i) }}
          <span v-if="stallCaption(occupant)" class="text-muted">
            - {{ stallCaption(occupant) }}
          </span>
        </strong>
        <KitIconButton
          v-if="stall.occupants.length > 1"
          variant="danger"
          size="small"
          :label="`Remove ${occupantName(occupant, i)}`"
          @click="store.removeOccupant(index, i)"
        >
          <font-awesome-icon :icon="['fas', 'trash']" />
        </KitIconButton>
      </div>
      <div class="form-columns">
        <div class="form-stack">
          <KitFormField
            v-slot="field"
            label="Affiliate"
            required
            hint="Who runs it, and what the map calls the stall."
            :error="problem(occupant, 'affiliate')"
          >
            <KitSelect
              v-bind="field"
              :model-value="occupant.affiliateId ?? undefined"
              :options="affiliates"
              placeholder="Select an affiliate"
              @update:model-value="occupant.affiliateId = $event"
            />
          </KitFormField>
          <OptionRow
            v-model="occupant.hideAffiliate"
            label="Hide the affiliate"
            hint="The map shows the title instead, with no affiliate logo or links."
          />
        </div>
        <div class="form-stack">
          <KitFormField
            v-slot="field"
            label="Title"
            :required="occupant.hideAffiliate"
            :hint="
              occupant.hideAffiliate
                ? 'What the map calls the stall.'
                : 'Shown in its panel. An ending such as (Day 1) shows on the map too.'
            "
            :error="problem(occupant, 'title')"
          >
            <KitTextField
              v-bind="field"
              v-model="occupant.title"
              :placeholder="occupant.hideAffiliate ? 'Front Desk' : 'Tea Bar (Day 1)'"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Offers"
            :hint="i ? undefined : 'Sets the stall\'s shape, and its color unless you pick one.'"
          >
            <KitSelect
              v-bind="field"
              :model-value="occupant.stallType"
              :options="STALL_TYPES"
              @update:model-value="setOffer(occupant, $event)"
            />
          </KitFormField>
          <KitFormField
            v-if="occupant.stallType === 'other'"
            v-slot="field"
            label="Offers, in Words"
            hint="Shown under its name on the map."
          >
            <KitTextField
              v-bind="field"
              v-model="occupant.typeLabel"
              placeholder="Omikuji, Art Raffle"
              autocomplete="off"
            />
          </KitFormField>
        </div>
      </div>
      <KitFormField
        v-slot="field"
        label="Booth Page"
        hint="Its own page for the event, linked from its panel."
      >
        <KitTextField
          v-bind="field"
          v-model="occupant.eventCarrd"
          type="url"
          placeholder="https://example.carrd.co"
          autocomplete="off"
        />
      </KitFormField>
      <KitFormField v-slot="field" label="Description" group>
        <MarkdownEditor
          v-bind="field"
          v-model="occupant.description"
          placeholder="What's on offer here"
        />
      </KitFormField>
      <FieldGroup label="Hours" hint="When it is here. With none, it is here all festival.">
        <div class="form-stack">
          <EventTimesField
            v-model="occupant.times"
            noun="Hours"
            add-label="Add Hours"
            start-label="Opens"
            end-label="Closes"
            :problem="tried ? timesProblem(occupant.times) : ''"
          />
        </div>
      </FieldGroup>
    </div>
    <div class="form-adds">
      <KitButton variant="success" size="small" @click="store.addOccupant(index)">
        <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
        Add Another Occupant
      </KitButton>
      <span class="text-muted text-sm">
        For a stall that changes hands between days: give each its own hours.
      </span>
    </div>
  </div>
</template>
