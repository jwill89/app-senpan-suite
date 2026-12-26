<script setup lang="ts">
/**
 * Admin Game Presets tab - manage reusable game templates. Each preset bundles
 * a set of win patterns with pre-written (markdown) game details so an admin can
 * start a recurring game in one click from the Game tab. A preset is made and edited in
 * PresetFormTab.
 */
import { onMounted } from 'vue'
import {
  KitButton,
  KitEmptyState,
  KitIconButton,
  KitLoadingState,
} from '@jwill89/shared-components-vue'
import PatternMini from '@/components/common/PatternMini.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import ListRow from '@/components/common/ui/ListRow.vue'
import PresetFormTab from './PresetFormTab.vue'
import { autoIntervalLabel } from '@/lib/constants'
import { usePresetsStore } from '@/stores/presets'
import { usePatternsStore } from '@/stores/patterns'

const presets = usePresetsStore()
const patterns = usePatternsStore()

onMounted(() => {
  void presets.loadPresets()
  // The pattern picker needs patterns/categories; AdminView loads them on entry,
  // but reload if they're somehow empty (e.g. deep-link straight to this tab).
  if (patterns.patterns.length === 0) {
    void patterns.loadPatterns()
  }
})

/** Pattern name lookup for rendering a preset's pattern chips in the list. */
function patternById(id: number) {
  return patterns.patterns.find((p) => p.id === id)
}
</script>

<template>
  <div class="tab-body">
    <PresetFormTab v-if="presets.editingPreset" />

    <!-- -- List ------------------------------------------------------------ -->
    <ManagerView v-else title="Game Presets" :icon="['fad', 'ballot']">
      <template #actions>
        <KitButton variant="success" size="small" @click="presets.newPreset()">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Preset
        </KitButton>
      </template>

      <p class="text-muted mb-12">
        Save reusable game templates - a set of win patterns plus pre-written game details. Pick a
        preset on the Game tab to start a game with everything filled in.
      </p>

      <KitLoadingState v-if="presets.presetsLoading" label="Loading presets..." />
      <KitEmptyState v-else-if="presets.presets.length === 0" title="No presets yet." />
      <div v-else class="list-rows">
        <ListRow v-for="preset in presets.presets" :key="preset.id">
          <h3 class="mt-0 mb-8">{{ preset.name }}</h3>
          <div class="pattern-cards">
            <div
              v-for="pid in preset.patternIds"
              :key="pid"
              class="pattern-card"
              :title="patternById(pid)?.name || 'Deleted pattern'"
            >
              <PatternMini v-if="patternById(pid)" :pattern-data="patternById(pid)!.patternData" />
              <span>{{ patternById(pid)?.name || 'Deleted pattern' }}</span>
            </div>
          </div>
          <p class="text-muted text-xs mt-8">
            {{ preset.gameDetails ? 'Includes game details' : 'No game details' }}
            <template v-if="preset.auto">
              - Auto-draw every {{ autoIntervalLabel(preset.autoInterval) }}</template
            >
          </p>
          <template #actions>
            <KitIconButton
              variant="success"
              size="small"
              :label="`Edit ${preset.name}`"
              title="Edit"
              @click="presets.editPreset(preset)"
            >
              <font-awesome-icon :icon="['fas', 'pen-to-square']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${preset.name}`"
              title="Delete"
              @click="presets.deletePreset(preset.id)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </template>
        </ListRow>
      </div>
    </ManagerView>
  </div>
</template>
