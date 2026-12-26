<script setup lang="ts">
/**
 * The selected layer's settings in the Ema designer: opacity for any layer, and
 * for text its words, font, size, colors, outline, bold/italic and alignment.
 *
 * Emits `patch` for every change so the canvas follows along live, and `commit`
 * when a change is complete - a slider let go, a color picked, the words left -
 * which is when the designer records an undo step. A one-tap change (a font, bold,
 * alignment) emits both at once.
 */
import { onBeforeUnmount, useId } from 'vue'
import {
  KitColorField,
  KitFormField,
  KitIconButton,
  KitTextarea,
} from '@jwill89/shared-components-vue'
import type { EmaFontChoices, EmaLayer, EmaLayerPatch, EmaTextAlign } from '@/lib/emaDesigner'
import EmaFontPicker from './EmaFontPicker.vue'
import EmaSlider from './EmaSlider.vue'

defineProps<{ layer: EmaLayer; choices: EmaFontChoices }>()
const emit = defineEmits<{ patch: [patch: EmaLayerPatch]; commit: [] }>()

const id = useId()

const ALIGNS: { value: EmaTextAlign; label: string; icon: string }[] = [
  { value: 'left', label: 'Align left', icon: 'align-left' },
  { value: 'center', label: 'Center', icon: 'align-center' },
  { value: 'right', label: 'Align right', icon: 'align-right' },
]

/** A change that is complete in one go. */
function set(patch: EmaLayerPatch): void {
  emit('patch', patch)
  emit('commit')
}

// The color field says every step of a drag and not where it ends, so a color is one change
// once it has stood still for a moment, or the panel goes.
const COLOR_SETTLES_MS = 400
let settling: number | undefined
function settle(): void {
  if (settling !== undefined) {
    window.clearTimeout(settling)
    settling = undefined
    emit('commit')
  }
}
function setColor(patch: EmaLayerPatch): void {
  emit('patch', patch)
  window.clearTimeout(settling)
  settling = window.setTimeout(settle, COLOR_SETTLES_MS)
}
onBeforeUnmount(settle)
</script>

<template>
  <div class="ema-props">
    <template v-if="layer.kind === 'text'">
      <KitFormField :id="`${id}-words`" v-slot="field" label="Words">
        <KitTextarea
          v-bind="field"
          class="ema-words"
          :rows="3"
          :model-value="layer.text"
          @update:model-value="emit('patch', { text: $event })"
          @change="emit('commit')"
        />
      </KitFormField>

      <div class="field">
        <span class="field-label">
          Font: <span class="fw-normal">{{ layer.fontFamily }}</span>
        </span>
        <EmaFontPicker
          :model-value="layer.fontFamily"
          :choices="choices"
          label="Font"
          @update:model-value="(fontFamily) => set({ fontFamily })"
        />
      </div>

      <EmaSlider
        :model-value="layer.fontSize"
        label="Size"
        :min="10"
        :max="200"
        unit=" px"
        @update:model-value="(fontSize) => emit('patch', { fontSize })"
        @change="emit('commit')"
      />

      <div class="ema-style-row">
        <div class="ema-toolbar-group" role="group" aria-label="Style">
          <KitIconButton
            label="Bold"
            title="Bold"
            :pressed="layer.bold"
            @click="set({ bold: !layer.bold })"
          >
            <font-awesome-icon :icon="['fas', 'bold']" />
          </KitIconButton>
          <KitIconButton
            label="Italic"
            title="Italic"
            :pressed="layer.italic"
            @click="set({ italic: !layer.italic })"
          >
            <font-awesome-icon :icon="['fas', 'italic']" />
          </KitIconButton>
        </div>
        <div class="ema-toolbar-group" role="group" aria-label="Alignment">
          <KitIconButton
            v-for="a in ALIGNS"
            :key="a.value"
            :label="a.label"
            :title="a.label"
            :pressed="layer.align === a.value"
            @click="set({ align: a.value })"
          >
            <font-awesome-icon :icon="['fas', a.icon]" />
          </KitIconButton>
        </div>
      </div>

      <div class="form-row">
        <KitFormField v-slot="field" label="Color">
          <KitColorField
            v-bind="field"
            :model-value="layer.fill"
            @update:model-value="setColor({ fill: $event || '#000000' })"
          />
        </KitFormField>
        <KitFormField v-slot="field" label="Outline">
          <KitColorField
            v-bind="field"
            :model-value="layer.stroke"
            @update:model-value="setColor({ stroke: $event || '#000000' })"
          />
        </KitFormField>
      </div>

      <EmaSlider
        :model-value="layer.strokeWidth"
        label="Outline width"
        :min="0"
        :max="16"
        unit=" px"
        @update:model-value="(strokeWidth) => emit('patch', { strokeWidth })"
        @change="emit('commit')"
      />
    </template>

    <EmaSlider
      :model-value="layer.opacity"
      label="Opacity"
      :min="0.05"
      :max="1"
      :step="0.05"
      percent
      @update:model-value="(opacity) => emit('patch', { opacity })"
      @change="emit('commit')"
    />
  </div>
</template>
