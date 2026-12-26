<script setup lang="ts">
/**
 * Admin Font Upload tab (Atelier Yao section). A logical FONT groups the
 * uploaded files sharing a base name as format variants (TTF/OTF/WOFF/WOFF2/
 * EOT, plus an auto-converted WOFF2 copy - created only when no WOFF2 was
 * uploaded). Fonts are licensed assets, so they are not downloadable by direct
 * link: they're served through obfuscated token URLs that rotate every 1-2
 * weeks, and each font may only be loaded by ITS allowed sites (this app is
 * always allowed - the font selector keeps working no matter what).
 *
 * The table stays slim - CSS name, served version, modified, actions - and
 * everything else lives in the Edit modal (FontEditModal): file names with
 * rename/delete, sizes, the served-version picker, and the font's allowed
 * sites. A live-preview panel renders custom text in any variant of the
 * selected font, so the converted WOFF2 can be compared against the uploads.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  KitButton,
  KitDataTable,
  KitDisclosure,
  KitFileField,
  KitFormField,
  KitTextField,
  type KitColumn,
  type KitSort,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import FontEditModal from '@/components/admin/FontEditModal.vue'
import { applyUploadedFonts, uploadedFontUrl } from '@/lib/theme'
import { cspNonce } from '@/lib/csp'
import { useFontsStore, fontShareUrl, toUploadedFont, FONT_KIT_URL } from '@/stores/fonts'
import { useUiStore } from '@/stores/ui'
import type { Font, FontVariant } from '@/api/client'
import { momentLabel } from '@/lib/datetime'
import { ACTIONS, momentColumn } from '@/lib/tables'

const fonts = useFontsStore()
const ui = useUiStore()

// -- External use (the kit embed) ---------------------------------------------

/** The <link> tag external sites paste into their custom code. */
const kitSnippet = `<link rel="stylesheet" href="${FONT_KIT_URL}">`

async function copyKitSnippet(): Promise<void> {
  try {
    await navigator.clipboard.writeText(kitSnippet)
    ui.notify('Embed code copied to clipboard', 'success')
  } catch {
    ui.notify(kitSnippet, 'info')
  }
}

// -- Upload -------------------------------------------------------------------

/** The kinds of font file the server takes. */
const KINDS = [
  { type: '.ttf', name: 'TTF' },
  { type: '.otf', name: 'OTF' },
  { type: '.woff', name: 'WOFF' },
  { type: '.woff2', name: 'WOFF2' },
  { type: '.eot', name: 'EOT' },
]

// -- Edit modal ---------------------------------------------------------------

/** Base name of the font open in the Edit modal (null = closed). */
const editingBase = ref<string | null>(null)

// -- Live preview -------------------------------------------------------------

/** Custom text shown in the live-preview panel. */
const previewText = ref('The quick brown fox jumps over the lazy dog 1234567890')
/** Whether the live-preview panel is expanded. Collapsed by default since the
 *  oversized sample stage takes up a fair bit of vertical space. */
const previewExpanded = ref(false)
/** Base name of the font selected for the live preview (null = none yet). */
const selectedBase = ref<string | null>(null)
/** The selected font's listing row (null when none selected). */
const selectedFont = computed(() => fonts.fonts.find((f) => f.base === selectedBase.value) ?? null)
/** Token of the variant the live preview renders. Defaults to the served one. */
const previewToken = ref('')
watch(selectedFont, (f, old) => {
  // Re-target on selection change or when the current token vanished (e.g. a
  // variant was deleted); keep the user's variant choice across list reloads.
  if (!f) {
    return
  }
  const stillThere = f.variants.some((v) => v.token === previewToken.value)
  if (old?.base !== f.base || !stillThere) {
    previewToken.value = f.servedToken
  }
})

/** Escapes a value for a single-quoted CSS string. */
function cssQuote(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

/** Ad-hoc preview family name for one variant of the selected font. */
function previewVariantFamily(f: Font, v: FontVariant): string {
  return `${f.family} (${v.name}${v.converted ? ' converted' : ''} preview)`
}

// Register ad-hoc @font-face rules for EVERY variant of the selected font, so
// the preview toggle can compare formats. These live in their own <style> and
// use "(... preview)" family names that never collide with the app-registered
// set; a variant's font only downloads when the preview actually renders it.
watch(
  [selectedFont, () => fonts.fonts],
  () => {
    let el = document.getElementById('font-preview-variants') as HTMLStyleElement | null
    if (!el) {
      el = document.createElement('style')
      el.id = 'font-preview-variants'
      el.nonce = cspNonce
      document.head.appendChild(el)
    }
    const f = selectedFont.value
    if (!f) {
      el.textContent = ''
      return
    }
    el.textContent = f.variants
      .map(
        (v) =>
          `@font-face{font-family:'${cssQuote(previewVariantFamily(f, v))}';src:url('${uploadedFontUrl(v.token)}');font-display:swap;}`,
      )
      .join('\n')
  },
  { deep: true },
)

// Remove the injected preview <style> when the tab unmounts - it lives in
// <head> outside this component's tree, so it would otherwise leak (and keep
// stale @font-face rules) after navigating away.
onBeforeUnmount(() => {
  document.getElementById('font-preview-variants')?.remove()
})

/** The variant currently previewed (null when none). */
const previewVariant = computed(
  () => selectedFont.value?.variants.find((v) => v.token === previewToken.value) ?? null,
)

/** CSS family the preview stage renders with (empty when none selected). */
const selectedFamily = computed(() => {
  const f = selectedFont.value
  const v = previewVariant.value
  return f && v ? previewVariantFamily(f, v) : ''
})

/** Selects a font for the live-preview panel above the table. Expands the panel
 *  so the chosen font is visible even if the preview was collapsed. */
function selectForPreview(base: string): void {
  selectedBase.value = base
  previewExpanded.value = true
}

// -- Table --------------------------------------------------------------------

const sort = ref<KitSort | null>({ key: 'family', direction: 'ascending' })

const fontColumns: KitColumn<Font>[] = [
  { key: 'family', label: 'CSS Name', sortable: true, rowHeader: true },
  { key: 'servedType', label: 'Serves', sortable: true },
  momentColumn('modified', 'Modified', (font) => font.modified),
  ACTIONS,
]

/** A font matches the search on its CSS family or any variant's file name. */
function fontMatches(f: Font, q: string): boolean {
  return (
    f.family.toLowerCase().includes(q) || f.variants.some((v) => v.name.toLowerCase().includes(q))
  )
}

/** True when the served variant is the auto-converted WOFF2 copy. */
function servesConverted(f: Font): boolean {
  return f.variants.some((v) => v.converted && v.token === f.servedToken)
}

/** Copies the tokenized URL of a font's SERVED variant to the clipboard. The
 *  token rotates every 1-2 weeks - for anything permanent, embed the kit. */
async function copyLink(f: Font): Promise<void> {
  const url = fontShareUrl(f.servedToken)
  try {
    await navigator.clipboard.writeText(url)
    ui.notify('Link copied - note it expires in 1-2 weeks (use the kit for embeds)', 'success')
  } catch {
    ui.notify(url, 'info')
  }
}

// Register (and re-register on upload/delete) the fonts' @font-face rules
// (each font's SERVED variant under its CSS name) so the picker and app-wide
// uses stay current. applyUploadedFonts also runs the oversized-metric clamp
// used by the board/header.
onMounted(() => fonts.loadFonts())
watch(
  () => fonts.fonts,
  () => {
    applyUploadedFonts(fonts.fonts.map(toUploadedFont))
    // Keep a valid font selected for the live preview: default to the first,
    // and re-pick if the selected one was deleted/renamed away.
    const stillPresent =
      selectedBase.value !== null && fonts.fonts.some((f) => f.base === selectedBase.value)
    if (!stillPresent) {
      selectedBase.value = fonts.fonts[0]?.base ?? null
    }
  },
  { deep: true },
)
</script>

<template>
  <div class="tab-body">
    <AdminPanel title="Font Upload" :icon="['fad', 'font']">
      <KitFormField v-slot="field" class="mb-16" group label="Upload fonts">
        <KitFileField
          v-bind="field"
          multiple
          drop
          :accept="KINDS"
          :busy="fonts.uploading"
          @add="fonts.uploadFonts"
        >
          <template #choose-icon><font-awesome-icon :icon="['fad', 'cloud-arrow-up']" /></template>
        </KitFileField>
      </KitFormField>

      <p class="text-muted text-xs mb-12">
        Files sharing a name (e.g.
        <span class="code-highlight">Jasper.ttf</span> +
        <span class="code-highlight">Jasper.woff2</span>) are versions of one font; fonts without a
        WOFF2 get one converted automatically. Fonts are protected: served through obfuscated links
        that rotate every 1-2 weeks, usable only by this app and each font's own allowed sites
        (managed via <strong>Edit</strong>).
      </p>

      <!-- External use: the kit embed snippet. -->
      <KitDisclosure class="font-panel mb-12" summary="Embed on External Sites" :heading-level="3">
        <KitFormField
          v-slot="field"
          label="Embed on an external site (e.g. Carrd)"
          hint="Paste this into the site's custom <head> code, then use each font with CSS: font-family: '<CSS Name>' (the table below). The kit URL never changes - font links inside it refresh automatically, and each site only receives the fonts whose Allowed Sites (Edit) include it."
        >
          <div class="font-inline-row">
            <KitTextField
              v-bind="field"
              readonly
              :model-value="kitSnippet"
              @focus="($event.target as HTMLInputElement).select()"
            >
              <template #button>
                <KitButton @click="copyKitSnippet">
                  <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy
                </KitButton>
              </template>
            </KitTextField>
          </div>
        </KitFormField>
      </KitDisclosure>

      <!-- Live preview: type any text, pick a font (row "Preview" action), and
           switch between its format variants. Collapsed by default. -->
      <KitDisclosure
        v-if="fonts.fonts.length"
        v-model:open="previewExpanded"
        class="font-panel mb-12"
        summary="Live Preview"
        :heading-level="3"
      >
        <KitFormField id="font-preview-text" v-slot="field" label="Preview text">
          <KitTextField
            v-bind="field"
            v-model="previewText"
            placeholder="Type text to preview..."
          />
        </KitFormField>
        <!-- Variant toggle: compare the font's formats (shown when it has
               more than one). -->
        <div
          v-if="selectedFont && selectedFont.variants.length > 1"
          class="font-variant-toggle"
          role="group"
        >
          <span class="text-muted text-xs">Version:</span>
          <KitButton
            v-for="v in selectedFont.variants"
            :key="v.token"
            size="small"
            :pressed="previewToken === v.token"
            @click="previewToken = v.token"
          >
            {{ v.type }}{{ v.converted ? ' (converted)' : '' }}
          </KitButton>
        </div>
        <div
          class="font-preview-stage"
          :style="selectedFamily ? { fontFamily: `'${selectedFamily}', serif` } : undefined"
        >
          <span v-if="selectedFamily">{{ previewText || 'Type text to preview...' }}</span>
          <span v-else class="text-muted">
            Select a font below (the “Preview” action) to see your text rendered here.
          </span>
        </div>
        <p v-if="selectedFont && previewVariant" class="text-muted text-xs mt-6 mb-0">
          Previewing <span class="code-highlight">{{ selectedFont.family }}</span> -
          {{ previewVariant.type }}{{ previewVariant.converted ? ' (converted)' : '' }}
        </p>
      </KitDisclosure>

      <KitDataTable
        v-model:sort="sort"
        :rows="fonts.fonts"
        :columns="fontColumns"
        row-key="base"
        label="Fonts"
        :searchable="fonts.fonts.length > 0"
        search-label="Search fonts"
        :matches="fontMatches"
        stack-below="54rem"
        :loading="fonts.loading"
        loading-label="Loading fonts..."
        empty-title="No fonts yet"
        empty-message="Choose or drop some files above."
        no-match-title="No fonts match the search"
      >
        <template #cell-servedType="{ row }">
          <span :title="servesConverted(row) ? 'Serving the auto-converted WOFF2 copy' : undefined">
            {{ row.servedType }}
            <font-awesome-icon
              v-if="servesConverted(row)"
              class="text-muted text-xs"
              :icon="['fas', 'rotate']"
            />
          </span>
        </template>
        <template #cell-modified="{ row }">
          <MomentText :text="momentLabel(row.modified)" />
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitButton
              size="small"
              :pressed="selectedBase === row.base && previewExpanded"
              title="Preview this font in the panel above"
              @click="selectForPreview(row.base)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'eye']" /></template> Preview
            </KitButton>
            <KitButton
              size="small"
              title="Copy the served version's tokenized URL (expires in 1-2 weeks - embed the kit stylesheet for anything permanent)"
              @click="copyLink(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy URL
            </KitButton>
            <KitButton
              variant="success"
              size="small"
              title="Edit this font: CSS name, served version, allowed sites, and files"
              @click="editingBase = row.base"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'pen-to-square']" /></template> Edit
            </KitButton>
            <KitButton
              variant="danger"
              size="small"
              title="Delete this font (all of its files)"
              @click="fonts.deleteFont(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template> Delete
            </KitButton>
          </div>
        </template>
      </KitDataTable>
    </AdminPanel>

    <FontEditModal v-if="editingBase" :base="editingBase" @close="editingBase = null" />
  </div>
</template>

<style scoped>
/* The two panels over the table: how to embed the fonts, and the live preview. */
.font-panel {
  padding: 0 18px;
  background: var(--panel-raised-bg);
  border-radius: var(--radius);
}

/* Input + button on one line (kit snippet). */
.font-inline-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

/* Format-variant toggle above the preview stage. */
.font-variant-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.font-preview-stage {
  margin-top: 12px;
  padding: 16px 18px;
  min-height: 144px;
  background: var(--panel-bg);
  border-radius: var(--radius);
  color: var(--highlight);

  /* The clamped font's own metrics; sample text wraps for long input.
     Large enough to judge fine details. */
  font-size: 4rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
</style>
