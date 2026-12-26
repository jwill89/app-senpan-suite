<script setup lang="ts">
/**
 * Admin Themes tab - theme CRUD with a structured design-token editor
 * (ThemeTokenEditor). A theme is a set of token overrides, not free-form CSS;
 * the applied stylesheet is generated from the tokens (server-side, and locally
 * for the live preview). A theme-list sidebar + the editor pane, with
 * set-active / clear-active controls. Activating applies the theme live.
 */
import { computed, watch } from 'vue'
import {
  KitButton,
  KitFormField,
  KitLoadingState,
  KitTextField,
} from '@jwill89/shared-components-vue'
import ThemeTokenEditor from '@/components/admin/ThemeTokenEditor.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { useThemeChecks } from '@/composables/useThemeChecks'
import { useStylesStore } from '@/stores/styles'

const styles = useStylesStore()
const { checks, checking, checkAll, recheck } = useThemeChecks()

// A theme just saved is measured again, where the list shows how it did before.
watch(
  () => styles.savingStyle,
  (saving) => {
    if (!saving && styles.editingStyle) {
      recheck(styles.editingStyle.id, styles.editingStyle.tokens)
    }
  },
)

// Writable view of the edited theme's token map (the store guarantees it's set
// while editing); lets the token editor bind via v-model.
const tokens = computed<Record<string, string>>({
  get: () => styles.editingStyle?.tokens ?? {},
  set: (v) => {
    if (styles.editingStyle) {
      styles.editingStyle.tokens = v
    }
  },
})
</script>

<template>
  <div class="tab-body">
    <AdminPanel title="Themes" :icon="['fad', 'palette']">
      <div class="styles-layout">
        <!-- Style list sidebar -->
        <div class="styles-sidebar">
          <div class="styles-list">
            <button
              v-for="st in styles.styles"
              :key="st.id"
              type="button"
              class="style-item"
              :class="{ 'is-selected': styles.editingStyle?.id === st.id }"
              :aria-current="styles.editingStyle?.id === st.id"
              @click="styles.loadStyle(st.id)"
            >
              <span class="style-name">{{ st.name }}</span>
              <StatusText v-if="st.isPublic">Public</StatusText>
              <StatusText v-if="st.id === styles.activeStyleId" tone="success">Active</StatusText>
              <StatusText v-if="checks.get(st.id)" :tone="checks.get(st.id)?.tone"
                >Contrast: {{ checks.get(st.id)?.words }}</StatusText
              >
            </button>
            <KitLoadingState
              v-if="styles.stylesLoading && styles.styles.length === 0"
              label="Loading..."
            />
            <p v-else-if="styles.styles.length === 0" class="text-muted text-sm p-8">
              No themes yet.
            </p>
          </div>
          <KitButton variant="success" @click="styles.newStyle()">New Theme</KitButton>
          <KitButton
            v-if="styles.editingStyle?.id && styles.editingStyle.id !== styles.activeStyleId"
            variant="primary"
            @click="styles.setActiveStyle(styles.editingStyle.id)"
          >
            Set Active
          </KitButton>
          <KitButton
            v-if="styles.activeStyleId !== null"
            variant="warning"
            @click="styles.setActiveStyle(null)"
          >
            Clear Active Theme
          </KitButton>
          <KitButton
            v-if="styles.styles.length > 0"
            :loading="checking"
            @click="checkAll(styles.styles.map((st) => st.id))"
          >
            Check All Themes
          </KitButton>
        </div>

        <!-- Style editor -->
        <div class="styles-editor">
          <div v-if="styles.editingStyle">
            <div class="styles-name">
              <KitFormField v-slot="field" label="Theme name" required>
                <KitTextField v-model="styles.editingStyle.name" v-bind="field" />
              </KitFormField>
              <KitButton variant="success" :loading="styles.savingStyle" @click="styles.saveStyle()"
                >Save</KitButton
              >
              <KitButton
                v-if="styles.editingStyle.id"
                variant="danger"
                @click="styles.deleteStyle(styles.editingStyle.id)"
                >Delete</KitButton
              >
            </div>

            <!-- Public/Private: only settable here (admin). Public themes appear in
                 the client-side picker; the admin's active theme is always offered
                 separately as a name-hiding "Default". -->
            <OptionRow
              v-model="styles.editingStyle.isPublic"
              class="mb"
              label="Public"
              hint="Players can pick this theme for themselves, each in their own browser. A private theme is for admins alone; the active theme is always offered as “Default”."
            />

            <ThemeTokenEditor v-model="tokens" />

            <!-- Decorative flourishes (SVG only - the board flourish inlines for
                 card export and the number flourish is a CSS mask) picked from the
                 shared image library. Empty = the app's built-in flourishes. -->
            <div class="flourish-options">
              <div class="flourish-option">
                <span class="field-label">Board Flourish</span>
                <p class="text-muted text-xs mb-8">
                  SVG drawn at the four corners of the player bingo board. Upload SVGs on the System
                  -> Images page. Leave unset to use the built-in flourish.
                </p>
                <ImagePicker v-model="styles.editingStyle.boardFlourish" :extensions="['.svg']" />
              </div>
              <div class="flourish-option">
                <span class="field-label">Number Flourish</span>
                <p class="text-muted text-xs mb-8">
                  SVG shown either side of the “Last Called” number (player view + Game tab). Leave
                  unset to use the built-in flourish.
                </p>
                <ImagePicker v-model="styles.editingStyle.numberFlourish" :extensions="['.svg']" />
              </div>
            </div>
          </div>
          <div v-else class="no-game-msg">Select a theme to edit or create a new one.</div>
        </div>
      </div>
    </AdminPanel>
  </div>
</template>

<style scoped>
/* Flourish pickers below the token editor. */
.flourish-options {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  margin-top: 16px;
}

.flourish-option {
  flex: 1 1 280px;
  min-width: 260px;
}

.flourish-option .field-label {
  font-weight: 600;
}
</style>
