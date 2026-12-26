<script setup lang="ts">
/**
 * Who is visiting a festival, at the foot of a page's header: "Visiting as Name @
 * World" with a way to change it, or a short form asking for it. The festival
 * dashboard and a plaque board's page both show it, and both keep the answer as the
 * festival's visit record on the device.
 *
 * The default slot is the sentence under the form's "Who's Visiting?" heading, saying
 * what the name is used for; the `actions` slot adds buttons beside Change.
 */
import { computed, ref } from 'vue'
import { KitButton, KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import { participantLabel } from '@/lib/participant'

const props = defineProps<{
  /** Who the page visits as now; '' until they say. */
  name: string
  world: string
  /** Whether the visitor may not change it here (a stamp card fixes it on the dashboard). */
  locked?: boolean
  /** Keeps a new answer; resolves false when it was refused, leaving the form open. */
  save: (name: string, world: string) => Promise<boolean>
}>()

const editing = ref(false)
const draftName = ref('')
const draftWorld = ref('')

const label = computed(() => (props.name ? participantLabel(props.name, props.world) : ''))

function edit(): void {
  draftName.value = props.name
  draftWorld.value = props.world
  editing.value = true
}

async function submit(): Promise<void> {
  if (await props.save(draftName.value, draftWorld.value)) {
    editing.value = false
  }
}
</script>

<template>
  <div class="festival-dash-visitor">
    <template v-if="label && !editing">
      <span>
        <font-awesome-icon :icon="['fad', 'user']" class="text-highlight" /> Visiting as
        <strong>{{ label }}</strong>
      </span>
      <span class="festival-dash-visitor-actions">
        <KitButton v-if="!locked" size="small" @click="edit"> Change </KitButton>
        <slot name="actions" />
      </span>
    </template>
    <form v-else class="festival-dash-form" @submit.prevent="submit">
      <!-- Level 3: the band sits in the page's header, under its h2 title. -->
      <FormSection title="Who's Visiting?" :level="2">
        <template #description><slot /></template>
        <KitFormField v-slot="field" label="Character Name">
          <KitTextField v-bind="field" v-model="draftName" autocomplete="off" />
        </KitFormField>
        <WorldPicker v-model="draftWorld" />
        <div class="form-actions">
          <KitButton type="submit" variant="success">Continue</KitButton>
          <KitButton v-if="editing" @click="editing = false"> Cancel </KitButton>
        </div>
      </FormSection>
    </form>
  </div>
</template>
