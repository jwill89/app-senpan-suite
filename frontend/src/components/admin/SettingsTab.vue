<script setup lang="ts">
/**
 * Admin Settings tab - the app's general, gameplay, fonts and branding, and
 * book-club settings, including the header/board font (with live preview).
 *
 * The header/board font is chosen from a single searched list in two groups:
 * fonts uploaded via System -> Font Upload (listed first) and
 * Google Fonts (the live API list when an API key is set, else the shared
 * FALLBACK_GOOGLE_FONTS list). Uploaded fonts' @font-face rules are registered
 * (applyUploadedFonts) so they preview live and can be selected. A saved
 * value that is in neither group is preserved as a "(custom)" option so
 * editing settings never silently drops it.
 */
import { computed, onMounted, watch } from 'vue'
import {
  KitButton,
  KitCombobox,
  KitFormField,
  KitNumberField,
  KitTextField,
  KitTextarea,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import { FALLBACK_GOOGLE_FONTS } from '@/lib/constants'
import { applyUploadedFonts } from '@/lib/theme'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useFontsStore, toUploadedFont } from '@/stores/fonts'

const app = useAppStore()
const auth = useAuthStore()
const fonts = useFontsStore()

/** One origin per line, as the allowlists' textareas show them. */
function originLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

/** The allowed tea-room API sites as the textarea shows them: one per line. */
const teaRoomOrigins = computed({
  get: () => app.settings.teaRoomOrigins.join('\n'),
  set: (text: string) => {
    app.settings.teaRoomOrigins = originLines(text)
  },
})

/** The sites that may frame a festival map, as the textarea shows them: one per line. */
const embedOrigins = computed({
  get: () => app.settings.embedOrigins.join('\n'),
  set: (text: string) => {
    app.settings.embedOrigins = originLines(text)
  },
})

/** Uploaded fonts' effective CSS family names, de-duplicated. */
const uploadedFontFamilies = computed(() => {
  const seen = new Set<string>()
  const families: string[] = []
  for (const f of fonts.fonts) {
    if (f.family && !seen.has(f.family)) {
      seen.add(f.family)
      families.push(f.family)
    }
  }
  return families
})

/** Google-font options: live Google Fonts (if available) else the fallback list. */
const fontOptions = computed(() =>
  app.googleFontsList.length ? app.googleFontsList : FALLBACK_GOOGLE_FONTS,
)

/**
 * The currently-saved header font when it appears in neither group (e.g. a Google
 * font not in the fallback list with no API key configured). Surfaced as a
 * "(custom)" option so the combo box never blanks out / silently drops the saved
 * value. Empty string when the value is already covered by a group.
 */
const customHeaderFont = computed(() => {
  const f = app.settings.headerFont.trim()
  if (!f) {
    return ''
  }
  if (uploadedFontFamilies.value.includes(f)) {
    return ''
  }
  if (fontOptions.value.includes(f)) {
    return ''
  }
  return f
})

/** Every font the header can take: a saved one the lists don't have, the uploaded, then Google's. */
const headerFonts = computed(() => [
  ...(customHeaderFont.value
    ? [{ value: customHeaderFont.value, label: `${customHeaderFont.value} (custom)` }]
    : []),
  ...uploadedFontFamilies.value.map((f) => ({ value: f, label: f, group: 'Uploaded Fonts' })),
  ...fontOptions.value
    .filter((f) => !uploadedFontFamilies.value.includes(f))
    .map((f) => ({ value: f, label: f, group: 'Google Fonts' })),
])

function setHeaderFont(font: string): void {
  app.settings.headerFont = font
  app.previewHeaderFont()
}

// Load the uploaded-font list and (re)register its @font-face rules so they
// preview live here and reflect any uploads/deletes done on the Font Upload tab.
// Re-applying the header font afterwards lets a saved uploaded font preview as
// soon as its @font-face is registered (it can't render before that).
onMounted(() => {
  void fonts.loadFonts()
  // The integrations are an admin's alone (the server refuses anyone else).
  if (auth.isAdmin) {
    void app.loadIntegrations()
  }
})
watch(
  () => fonts.fonts,
  () => {
    applyUploadedFonts(fonts.fonts.map(toUploadedFont))
    app.previewHeaderFont()
  },
  { deep: true },
)
</script>

<template>
  <div class="tab-body">
    <AdminPanel title="Settings" :icon="['fad', 'gear']">
      <!-- Two columns of about one height, each a stack of cards, and one column where
           there isn't room for two. -->
      <div class="settings-columns">
        <div class="form-stack">
          <!-- General ----------------------------------------------------- -->
          <section class="settings-card form-stack">
            <h3 class="section-heading">
              <font-awesome-icon :icon="['fad', 'sliders']" /> General
            </h3>
            <KitFormField
              v-slot="field"
              label="App Title"
              hint="Displayed in the browser tab and home page header."
            >
              <KitTextField v-bind="field" v-model="app.settings.appTitle" placeholder="My App" />
            </KitFormField>
            <KitFormField
              v-slot="field"
              label="Bingo Join Prompt"
              hint="Shown on the home page above the board-ID field where players join a game. Markdown."
              group
            >
              <MarkdownEditor
                v-bind="field"
                v-model="app.settings.bingoJoinPrompt"
                :limit="500"
                placeholder="Enter your unique bingo board ID to play"
              />
            </KitFormField>
            <OptionRow
              v-model="app.settings.hideBingo"
              label="Hide Bingo"
              hint="Takes Join Bingo and Custom Card off the public home page, for a stretch when no game is running. Existing board and request links keep working."
            />
            <OptionRow
              v-model="app.settings.hideCustomCards"
              label="Hide Custom Cards"
              hint="Takes only the Custom Card request off the public home page, for when requests are closed but games are still running. Hide Bingo already hides it. Existing request links keep working."
            />
            <KitFormField
              v-slot="field"
              label="Allowed sites for the public tea-room API"
              hint="Sites whose pages may read the public tea-room data from a browser, one origin per line, such as https://senpan.cafe. https://*.example.com covers every subdomain. Leave empty to allow none."
            >
              <KitTextarea
                v-bind="field"
                v-model="teaRoomOrigins"
                :rows="3"
                placeholder="https://senpan.cafe&#10;https://*.senpan.cafe"
              />
            </KitFormField>
            <KitFormField
              v-slot="field"
              label="Sites that may show a festival map in a frame"
              hint="Sites whose pages may embed a festival map (the snippet the Festival Map page hands out), one origin per line, such as https://senpan.cafe. https://*.example.com covers every subdomain. Leave empty to allow none."
            >
              <KitTextarea
                v-bind="field"
                v-model="embedOrigins"
                :rows="3"
                placeholder="https://senpan.cafe&#10;https://*.senpan.cafe"
              />
            </KitFormField>
          </section>
        </div>
        <div class="form-stack">
          <!-- Gameplay ----------------------------------------------------- -->
          <section class="settings-card form-stack">
            <h3 class="section-heading"><font-awesome-icon :icon="['fad', 'dice']" /> Gameplay</h3>
            <!-- The draw delay is set live on the Game page (in-game "Draw Delay"
               selector), which persists + broadcasts it, so it isn't set here. -->
            <KitFormField
              v-slot="field"
              label="Frequent Winner Threshold"
              hint="How many wins before a player is flagged as a frequent winner."
            >
              <KitNumberField
                v-bind="field"
                :model-value="app.settings.frequentWinnerThreshold"
                :min="1"
                :max="100"
                @update:model-value="app.settings.frequentWinnerThreshold = $event ?? 1"
              />
            </KitFormField>
            <KitFormField
              v-slot="field"
              label="Frequent Winner Lookback (hours)"
              hint="Time window to check for frequent winners (1-168 hours)."
            >
              <KitNumberField
                v-bind="field"
                :model-value="app.settings.frequentWinnerHours"
                :min="1"
                :max="168"
                @update:model-value="app.settings.frequentWinnerHours = $event ?? 1"
              />
            </KitFormField>
            <KitFormField
              v-slot="field"
              label='"It&apos;s Yoever" Cooldown (seconds)'
              hint="How long each player must wait between triggering the It's Yoever reaction (0-3600; 0 disables the limit)."
            >
              <KitNumberField
                v-bind="field"
                :model-value="app.settings.yoeverCooldownSeconds"
                :min="0"
                :max="3600"
                @update:model-value="app.settings.yoeverCooldownSeconds = $event ?? 0"
              />
            </KitFormField>
            <KitFormField
              v-slot="field"
              label="Custom Card Cost (gil)"
              hint="Gil price shown on the public Personal Card Requests page for a custom bingo card."
            >
              <KitNumberField
                v-bind="field"
                :model-value="app.settings.customCardCost"
                :min="0"
                :max="1000000000"
                @update:model-value="app.settings.customCardCost = $event ?? 0"
              />
            </KitFormField>
            <OptionRow
              v-model="app.settings.disableBingoHints"
              label="Disable Bingo Hints"
              hint="A player's square pulses twice when its number is called, as a hint to stamp it. It never stamps the square, and numbers called before they joined don't pulse. This turns the pulse off for everyone."
            />
          </section>
          <!-- Book Clubs ----------------------------------------------------- -->
          <section class="settings-card form-stack">
            <h3 class="section-heading">
              <font-awesome-icon :icon="['fad', 'book-open-cover']" /> Book Clubs
            </h3>
            <KitFormField
              v-slot="field"
              label="AniList API URL"
              hint='GraphQL endpoint for the "Pull from AniList" lookup when adding reading list items. No API key needed.'
            >
              <KitTextField
                v-bind="field"
                v-model="app.settings.aniListApiUrl"
                placeholder="https://graphql.anilist.co"
              />
            </KitFormField>
          </section>
          <!-- Fonts & Branding --------------------------------------------- -->
          <section class="settings-card form-stack">
            <h3 class="section-heading">
              <font-awesome-icon :icon="['fad', 'font']" /> Fonts &amp; Branding
            </h3>
            <!-- The key is one of the integrations, which only an admin reads or
               saves (GET/PUT /api/v1/settings/integrations). -->
            <KitFormField v-if="auth.isAdmin" label="Google Fonts API Key">
              <template #default="field">
                <KitTextField
                  v-bind="field"
                  v-model="app.integrations.googleFontsApiKey"
                  type="password"
                  placeholder="Enter API key for font autocomplete"
                  autocomplete="off"
                />
              </template>
              <template #hint>
                Optional. Enables full font autocomplete from Google Fonts.
                <a
                  href="https://developers.google.com/fonts/docs/developer_api#APIKey"
                  target="_blank"
                  rel="noopener"
                  >Get a free key <font-awesome-icon :icon="['fas', 'arrow-up-right-from-square']"
                /></a>
              </template>
            </KitFormField>
            <KitFormField label="Header / Board Font">
              <template #default="field">
                <div class="flex gap-sm">
                  <KitCombobox
                    v-bind="field"
                    :model-value="app.settings.headerFont || null"
                    class="flex-1"
                    :options="headerFonts"
                    placeholder="Search the fonts"
                    empty-text="No font by that name"
                    @update:model-value="setHeaderFont"
                  />
                  <KitButton
                    href="https://fonts.google.com"
                    target="_blank"
                    rel="noopener"
                    class="nowrap"
                  >
                    Browse Fonts <font-awesome-icon :icon="['fas', 'arrow-up-right-from-square']" />
                  </KitButton>
                </div>
              </template>
              <template #hint>
                Choose a Google font or one uploaded under System -> Font Upload (uploaded fonts are
                listed first). The preview below updates live.
              </template>
            </KitFormField>
            <div
              class="font-preview"
              :style="{ fontFamily: '\'' + (app.settings.headerFont || 'Arapey') + '\', serif' }"
            >
              <span class="font-preview-bingo">B I N G O</span><br />
              <span class="font-preview-numbers">1 &nbsp; 23 &nbsp; 45 &nbsp; 67</span><br />
              <span class="font-preview-title">
                {{ app.settings.appTitle || 'App Title' }}
              </span>
            </div>
          </section>
        </div>
      </div>

      <FormActions align="start">
        <KitButton
          variant="success"
          :loading="app.savingSettings"
          @click="app.saveSettings(auth.isAdmin)"
        >
          Save Settings
        </KitButton>
      </FormActions>
    </AdminPanel>
  </div>
</template>

<style scoped>
.settings-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  gap: 16px 20px;
  align-items: start;
  margin-bottom: 20px;
}

.settings-card {
  padding: 16px 18px;
  background: var(--panel-raised-bg);
  border-radius: var(--radius);
}

.settings-card > .section-heading {
  margin: 0;
}

/* The three sample lines inside the live font preview (chosen header font). */
.font-preview-bingo {
  font-size: 2rem;
  font-weight: 800;
  letter-spacing: 2px;
}

.font-preview-numbers {
  font-size: 1.3rem;
  font-weight: 700;
}

.font-preview-title {
  font-size: 3rem;
  font-weight: 700;
  text-transform: uppercase;
}
</style>
