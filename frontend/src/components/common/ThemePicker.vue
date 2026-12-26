<script setup lang="ts">
/**
 * Client-side theme picker. Lets a player choose any Public theme for their own
 * browser (persisted via the app store's theme preference). "Default" always
 * follows whatever theme the admin has activated - its real name is deliberately
 * never shown. The picker is hidden entirely when there are no public themes to
 * choose from (a lone "Default" option is pointless).
 */
import { onMounted, ref } from 'vue'
import { KitSelect } from '@jwill89/shared-components-vue'
import { api, unwrap, type PublicStyle } from '@/api/client'
import { useAppStore } from '@/stores/app'

const app = useAppStore()
const publicThemes = ref<PublicStyle[]>([])

onMounted(async () => {
  try {
    const data = await unwrap(api.GET('/styles/public'))
    publicThemes.value = data.styles
  } catch {
    /* silent - the picker just stays hidden if the list can't load */
  }
})

function onChange(id: string): void {
  void app.setThemePreference(id)
}
</script>

<template>
  <div v-if="publicThemes.length" class="theme-picker">
    <font-awesome-icon :icon="['fad', 'palette']" />
    <span class="theme-picker__label">Theme</span>
    <KitSelect
      :model-value="app.themePreference"
      aria-label="Choose a theme"
      :options="[
        { value: 'default', label: 'Default' },
        ...publicThemes.map((t) => ({ value: String(t.id), label: t.name })),
      ]"
      @update:model-value="onChange"
    />
  </div>
</template>

<style scoped>
.theme-picker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.9rem;
}

.theme-picker__label {
  font-weight: 600;
}
</style>
