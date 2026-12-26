<script setup lang="ts">
/**
 * Admin game preset create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what it is and how its game draws, then the patterns that win it.
 *
 * Hosted by the Game Presets manager (PresetsTab), which shows it while the store has a preset
 * open: saving and Cancel both close that.
 */
import { computed } from 'vue'
import { KitFormField, KitSelect, KitTextField } from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import PatternPicker from '@/components/common/ui/PatternPicker.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import { AUTO_INTERVAL_OPTIONS, autoIntervalLabel } from '@/lib/constants'
import { usePatternsStore } from '@/stores/patterns'
import { usePresetsStore } from '@/stores/presets'

const presets = usePresetsStore()
const patterns = usePatternsStore()

const form = computed(() => presets.editingPreset)
const intervals: { value: number; label: string }[] = AUTO_INTERVAL_OPTIONS.map((s) => ({
  value: s,
  label: autoIntervalLabel(s),
}))

const problems = computed(() => ({
  name: form.value?.name.trim() ? '' : 'Give the preset a name.',
  patterns: form.value?.patternIds.length ? '' : 'Pick at least one pattern.',
}))
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Preset' : 'New Preset'"
    :icon="['fad', 'ballot']"
    :form="form"
    save-label="Save Preset"
    :saving="presets.savingPreset"
    :problems="problems"
    @save="presets.savePreset()"
    @cancel="presets.cancelEdit()"
  >
    <FormSection title="Basics">
      <div class="form-columns">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Name" required :error="shown.name">
            <KitTextField
              v-bind="field"
              v-model="form.name"
              placeholder="Friday Night Blackout"
              autocomplete="off"
            />
          </KitFormField>
          <OptionRow
            v-model="form.auto"
            label="Auto-draw"
            hint="A game started from it draws its own numbers."
          />
          <div v-if="form.auto" class="option-fields">
            <KitFormField v-slot="field" label="Time Between Calls">
              <KitSelect v-bind="field" v-model="form.autoInterval" :options="intervals" />
            </KitFormField>
          </div>
        </div>
        <KitFormField
          v-slot="field"
          label="Game Details"
          hint="Shown to the players beside the game."
          group
        >
          <MarkdownEditor
            v-bind="field"
            v-model="form.gameDetails"
            placeholder="The rules and the prizes"
          />
        </KitFormField>
      </div>
    </FormSection>

    <FormSection title="Win Patterns" description="Any one of them wins the game.">
      <p v-if="!patterns.patterns.length" class="text-muted">Create some win patterns first.</p>
      <FieldGroup v-else label="Patterns" required :error="shown.patterns">
        <PatternPicker v-model="form.patternIds" />
      </FieldGroup>
    </FormSection>
  </RecordForm>
</template>
