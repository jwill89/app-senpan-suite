<script setup lang="ts">
/**
 * Structured theme editor: one row per design token (a color swatch + value
 * field), grouped by role, with a collapsible live preview that exercises every
 * token (surfaces, text, buttons, status, the bingo board, and a modal/shadow).
 * A theme is just a set of token overrides - there is no free-form CSS - so this
 * is the whole editor. The bound value is a `{ tokenName: cssValue }` map.
 */
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import {
  KitAlert,
  KitButton,
  KitColorField,
  KitDisclosure,
  KitFormField,
  KitTextField,
} from '@jwill89/shared-components-vue'
import WcagFinding from '@/components/admin/WcagFinding.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { kitPalette, kitPaletteStyle } from '@/lib/kitPalette'
import {
  THEME_TOKEN_GROUPS,
  THEME_TOKENS,
  toHex,
  toHex8,
  toRgb,
  withDefaults as withTokenDefaults,
  type Rgba,
  type ThemeTokenMeta,
} from '@/lib/theme-tokens'
import { auditTheme } from '@/lib/wcag'

const props = defineProps<{ modelValue: Record<string, string> }>()
const emit = defineEmits<{ 'update:modelValue': [Record<string, string>] }>()

/** Preview is collapsed by default - opt-in so the editor stays compact. */
const showPreview = ref(false)

/** Current value for a token, falling back to its default. */
function valueOf(t: ThemeTokenMeta): string {
  return props.modelValue[t.name] ?? t.default
}

/** Emit an updated copy of the token map with one token changed. */
function setToken(name: string, value: string): void {
  emit('update:modelValue', { ...props.modelValue, [name]: value })
}

/** Parses any CSS color (hex, rgb/rgba, modern slash form, named) to RGBA via
 *  the browser, so the swatch + opacity slider can read existing values in any
 *  format an admin may have saved.
 *
 *  Memoized by input string: `swatchHex` runs this per token in the template, so
 *  without a cache each re-render (every keystroke/color-drag) would force ~one
 *  layout reflow per token. Re-renders reuse the same value strings, so the cache
 *  makes them free; only a newly-typed value touches the DOM. */
const colorCache = new Map<string, Rgba>()

function parseColor(input: string): Rgba {
  const cached = colorCache.get(input)
  if (cached) {
    return cached
  }
  let result: Rgba = { r: 0, g: 0, b: 0, a: 1 }
  const el = document.createElement('div')
  el.style.color = input
  if (el.style.color) {
    document.body.appendChild(el)
    const [r, g, b, a] = getComputedStyle(el).color.match(/[\d.]+/g) ?? []
    el.remove()
    if (r !== undefined && g !== undefined && b !== undefined) {
      result = { r: +r, g: +g, b: +b, a: a !== undefined ? +a : 1 }
    }
  }
  colorCache.set(input, result)
  return result
}

/** A token's color as the field takes it: `#rrggbb`, or `#rrggbbaa` where it may be see-through. */
function fieldValue(t: ThemeTokenMeta): string {
  const color = parseColor(valueOf(t))
  return t.alpha ? toHex8(color) : toHex(color)
}

/** Keeps a chosen color, a see-through one as `rgb(r g b / a%)`; clearing it takes the default. */
function chooseColor(t: ThemeTokenMeta, value: string): void {
  setToken(t.name, value === '' ? t.default : t.alpha ? toRgb(parseColor(value)) : value)
}

/** The edited theme, every token set. */
const theme = computed(() => withTokenDefaults(props.modelValue))

/**
 * Inline custom properties, so the preview shows the edited tokens, and the component kit's
 * colors as they are worked out from them.
 */
const previewStyle = computed(() => {
  const s: Record<string, string> = {}
  for (const t of THEME_TOKENS) {
    s[`--${t.name}`] = valueOf(t)
  }
  const palette = kitPalette(theme.value)
  return palette ? { ...s, ...kitPaletteStyle(palette) } : s
})

/** The kit's surfaces, each shown with what is written on it. */
const SURFACES = [
  { token: 'surface', fill: 'var(--kit-surface)', name: 'On the page' },
  { token: 'surface-raised', fill: 'var(--kit-surface-raised)', name: 'On a panel' },
  { token: 'surface-sunken', fill: 'var(--kit-surface-sunken)', name: 'On a raised surface' },
] as const

/** Each kind of message, in words. */
const MESSAGES = [
  { tone: 'info', words: 'Something to know.' },
  { tone: 'success', words: 'It worked.' },
  { tone: 'warning', words: 'Take care.' },
  { tone: 'error', words: 'It went wrong.' },
] as const

const sampleField = ref('Input field')

// -- WCAG compliance report ---------------------------------------------------
const showReport = ref(false)
/** When true, the report lists every check, not just the problems. */
const showAllChecks = ref(false)
/** Live audit of the edited theme (tokens merged over the defaults). Recomputes
 *  on every token edit, so the verdict + findings update as colors change. */
const report = computed(() => auditTheme(theme.value))
const verdictLabel = computed(() =>
  report.value.level === 'AAA' ? 'WCAG AAA' : report.value.level === 'AA' ? 'WCAG AA' : 'Below AA',
)

// "Find in preview": open the preview and flash the element a pairing renders as.
const stageRef = useTemplateRef<HTMLElement>('stageRef')
async function revealInPreview(id: string): Promise<void> {
  showPreview.value = true
  await nextTick()
  const el = stageRef.value?.querySelector<HTMLElement>(`[data-pair~="${id}"]`)
  if (!el) {
    return
  }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  el.classList.remove('theme-preview-flash')
  // Reflow so re-adding the class restarts the animation on repeat clicks.
  // eslint-disable-next-line @typescript-eslint/no-meaningless-void-operator -- the read is the point: it forces layout, and void marks it as deliberate (a bare read would trip no-unused-expressions)
  void el.offsetWidth
  el.classList.add('theme-preview-flash')
  window.setTimeout(() => el.classList.remove('theme-preview-flash'), 1600)
}
</script>

<template>
  <div class="token-editor">
    <!-- Live preview: representative chrome painted with the edited tokens. Closed by
         default; open it to "feel" a theme before saving. -->
    <KitDisclosure v-model:open="showPreview" :heading-level="3">
      <template #summary>
        Live preview
        <span class="token-preview-hint"
          >- hover the buttons &amp; board cells to see hover colors</span
        >
      </template>
      <div ref="stageRef" class="token-preview-stage" :style="previewStyle">
        <div class="theme-preview-grid">
          <!-- Surfaces & text: the real panel object, real body/muted/link
               inheritance, and a real nested .subpanel. -->
          <section class="admin-panel theme-preview-panel">
            <h3 class="section-heading" data-pair="heading-panel heading-page">
              Heading &amp; highlight
            </h3>
            <p data-pair="body-panel body-page">Primary body text on a panel surface.</p>
            <p class="text-muted text-sm" data-pair="muted-panel muted-page">
              Muted secondary text.
            </p>
            <p>
              A themed
              <a href="#" data-pair="link-panel link-page" @click.prevent>hyperlink</a>
              in a sentence.
            </p>
            <div class="subpanel" data-pair="body-raised muted-raised heading-raised">
              <h4 class="section-heading">Raised surface</h4>
              <p>Rows, chips and nested panels.</p>
              <p class="text-muted text-sm">Secondary text on the raised surface.</p>
            </div>
            <KitTextField
              model-value="Input field"
              readonly
              aria-label="Sample input"
              data-pair="input-text placeholder"
            />
          </section>

          <!-- Status words and the winner chip. -->
          <section class="admin-panel theme-preview-panel">
            <h3 class="section-heading">Statuses</h3>
            <div class="flex-row">
              <StatusText tone="success">Paid</StatusText>
              <StatusText tone="error">Error</StatusText>
              <StatusText tone="warning">Skip</StatusText>
            </div>
            <div class="winner-chips">
              <span class="winner-chip" data-pair="winner-chip">ABC123</span>
            </div>
          </section>

          <!-- Bingo board & called numbers: the real board objects at real size
               (spans the grid so the cells fit) plus the real tracker. The
               pattern-hit cell is the one carrier of --highlight-glow. -->
          <section class="admin-panel theme-preview-panel theme-preview-panel--wide">
            <h3 class="section-heading">Bingo board</h3>
            <div class="bingo-board theme-preview-board">
              <div class="bingo-board__header" data-pair="bingo-top bingo-bottom">
                <span>B</span><span>I</span><span>N</span><span>G</span><span>O</span>
              </div>
              <div class="bingo-board__grid">
                <div class="bingo-board__cell" data-pair="board-num board-num-hover">
                  <span class="bingo-board__cell-num">7</span>
                </div>
                <div class="bingo-board__cell"><span class="bingo-board__cell-num">23</span></div>
                <div class="bingo-board__cell is-free" data-pair="free-num">
                  <span class="bingo-board__cell-num">FREE</span>
                </div>
                <div class="bingo-board__cell bingo-board__cell--pattern-hit">
                  <span class="bingo-board__cell-num">52</span>
                </div>
                <div class="bingo-board__cell"><span class="bingo-board__cell-num">68</span></div>
              </div>
            </div>
            <div class="called-numbers__cols theme-preview-tracker">
              <div class="called-numbers__col">
                <div class="called-numbers__col-header">B</div>
                <div class="called-numbers__num-cell">3</div>
              </div>
              <div class="called-numbers__col">
                <div class="called-numbers__col-header">I</div>
                <div class="called-numbers__num-cell">19</div>
              </div>
              <div class="called-numbers__col called-numbers__col--unused">
                <div class="called-numbers__col-header">N</div>
                <div class="called-numbers__num-cell">31</div>
              </div>
              <div class="called-numbers__col">
                <div class="called-numbers__col-header">G</div>
                <div class="called-numbers__num-cell is-called" data-pair="called-num">52</div>
              </div>
              <div class="called-numbers__col">
                <div class="called-numbers__col-header">O</div>
                <div class="called-numbers__num-cell">68</div>
              </div>
            </div>
          </section>

          <!-- The component kit's parts, in the colors worked out from this theme. -->
          <section class="admin-panel theme-preview-panel theme-preview-panel--wide">
            <h3 class="section-heading">Buttons, fields and messages</h3>
            <div class="form-actions">
              <KitButton variant="primary" data-pair="kit-button-primary">Primary</KitButton>
              <KitButton data-pair="kit-button-secondary">Secondary</KitButton>
              <KitButton variant="success" data-pair="kit-button-success">Confirm</KitButton>
              <KitButton variant="warning" data-pair="kit-button-warning">Caution</KitButton>
              <KitButton variant="danger" data-pair="kit-button-danger">Delete</KitButton>
            </div>
            <div class="theme-preview-kit">
              <div
                v-for="surface in SURFACES"
                :key="surface.token"
                class="theme-preview-surface"
                :style="{ background: surface.fill }"
                :data-pair="`kit-${surface.token}`"
              >
                <strong class="theme-preview-title">{{ surface.name }}</strong>
                <span>Text, and <span class="text-muted">muted text</span></span>
                <span class="theme-preview-tones">
                  <span class="theme-preview-tone--error">Error</span>
                  <span class="theme-preview-tone--success">Success</span>
                  <span class="theme-preview-tone--warning">Warning</span>
                </span>
                <span class="theme-preview-tones">
                  <KitButton variant="quiet" size="small">Quiet</KitButton>
                  <KitButton variant="plain" size="small">Plain</KitButton>
                </span>
              </div>
              <div class="theme-preview-surface">
                <KitFormField v-slot="field" label="A field" hint="What it is for.">
                  <KitTextField v-model="sampleField" v-bind="field" data-pair="kit-field-fill" />
                </KitFormField>
                <span class="theme-preview-option" data-pair="kit-list">A highlighted option</span>
                <span class="theme-preview-note" data-pair="kit-tooltip">A tooltip</span>
              </div>
            </div>
            <div class="theme-preview-messages">
              <KitAlert
                v-for="message in MESSAGES"
                :key="message.tone"
                :tone="message.tone"
                :data-pair="`kit-${message.tone}`"
              >
                {{ message.words }} <span class="text-muted">More about it.</span>
              </KitAlert>
            </div>
          </section>
        </div>
      </div>
    </KitDisclosure>

    <!-- WCAG compliance report: live audit of the edited theme's contrast. -->
    <KitDisclosure v-model:open="showReport" :heading-level="3">
      <template #summary>
        Check WCAG compliance
        <span class="wcag-verdict" :class="`wcag-verdict--${report.level.toLowerCase()}`">{{
          verdictLabel
        }}</span>
      </template>
      <div class="wcag-body">
        <p class="wcag-summary">
          <template v-if="report.level === 'AAA'"
            >Every one of the {{ report.results.length }} pairings meets WCAG 2.2
            <strong>AAA</strong> (the strictest level).</template
          >
          <template v-else-if="report.level === 'AA'"
            >Meets WCAG 2.2 <strong>AA</strong>.
            <strong>{{ report.warnings.length }}</strong> pairing(s) are readable but fall short of
            AAA (7:1 for normal text).</template
          >
          <template v-else
            ><strong>{{ report.errors.length }}</strong> pairing(s) fail WCAG 2.2 AA - these are
            hard to read and should be fixed.</template
          >
        </p>

        <!-- Findings: errors first, then AA-only warnings, then (optionally) every one. -->
        <div v-if="report.errors.length" class="wcag-group">
          <h4 class="wcag-heading wcag-heading--error">
            <font-awesome-icon :icon="['fas', 'circle-xmark']" /> Fails AA - fix these ({{
              report.errors.length
            }})
          </h4>
          <ul class="list-stack">
            <WcagFinding
              v-for="r in report.errors"
              :key="r.id"
              :finding="r"
              @find="revealInPreview(r.preview)"
            />
          </ul>
        </div>

        <div v-if="report.warnings.length" class="wcag-group">
          <h4 class="wcag-heading wcag-heading--warn">
            <font-awesome-icon :icon="['fas', 'triangle-exclamation']" /> Passes AA, short of AAA
            ({{ report.warnings.length }})
          </h4>
          <ul class="list-stack">
            <WcagFinding
              v-for="r in report.warnings"
              :key="r.id"
              :finding="r"
              @find="revealInPreview(r.preview)"
            />
          </ul>
        </div>

        <!-- Full list of every check (passes included), opt-in to avoid clutter. -->
        <KitDisclosure v-model:open="showAllChecks" :heading-level="4">
          <template #summary>All {{ report.results.length }} checks</template>
          <ul v-if="showAllChecks" class="list-stack">
            <WcagFinding
              v-for="r in report.results"
              :key="r.id"
              :finding="r"
              @find="revealInPreview(r.preview)"
            />
          </ul>
        </KitDisclosure>

        <p class="wcag-count">
          {{ report.passes.length }} of {{ report.results.length }} pairings meet AAA - updates live
          as you edit colors.
        </p>
      </div>
    </KitDisclosure>

    <div v-for="group in THEME_TOKEN_GROUPS" :key="group.title">
      <h3 class="token-group-title">{{ group.title }}</h3>
      <div class="token-rows">
        <KitFormField
          v-for="t in group.tokens"
          :key="t.name"
          v-slot="field"
          :label="t.label"
          :hint="t.desc"
        >
          <KitColorField
            v-bind="field"
            :model-value="fieldValue(t)"
            :alpha="t.alpha"
            :clear-label="`Back to the default: ${t.label}`"
            @update:model-value="chooseColor(t, $event)"
          >
            <template #clear><font-awesome-icon :icon="['fas', 'rotate-left']" /></template>
          </KitColorField>
        </KitFormField>
      </div>
    </div>
  </div>
</template>

<style scoped>
.token-editor {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* -- The live preview ------------------------------------------------------- */
.token-preview-hint {
  color: var(--text-muted);
  font-weight: 400;
  font-size: 0.8rem;
}

@media (width <= 560px) {
  .token-preview-hint {
    display: none;
  }
}

.token-preview-stage {
  background: var(--page-bg);
  color: var(--text);
  padding: 16px;
}

.theme-preview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 14px;
  align-items: start;
}

/* Containment only. Everything below sets GEOMETRY - never color. The preview
   is built from the app's own objects and the kit's components (.admin-panel, KitButton,
   StatusText, .bingo-board, .called-numbers) so what an editor sees IS what the app renders;
   re-declaring a color here would build a replica that drifts from the app.
   The stage's `color` is the one exception and is load-bearing: an inherited
   color is an already-resolved value, so a bare <p> inheriting from the real
   <body> would paint the SAVED theme's --text. Declared here it resolves against
   the stage's own inline custom properties (previewStyle) and every descendant -
   including .subpanel, which declares no color - inherits the
   EDITED token. */
.theme-preview-panel {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* The board is ~396px at the real 68px cell, wider than one grid track. */
.theme-preview-panel--wide {
  grid-column: 1 / -1;
}

/* .section-heading ships an 8px bottom margin for margin-spaced panels; this
   panel is a flex column with its own gap. Child combinator on purpose - the
   .section-heading inside .subpanel keeps the real margin. */
.theme-preview-panel > .section-heading {
  margin-bottom: 0;
}

/* .bingo-board is inline-block in the app; as a flex item it would stretch and
   leave the cells adrift in oversized tracks. */
.theme-preview-board {
  align-self: flex-start;
}

/* The cell sizes itself off the VIEWPORT (player.css: min(68px, calc((100vw -
   100px) / 5))), which assumes the board sits near the page edges. Here it is
   nested admin-panel > token-preview > stage > panel, so the same formula needs a
   wider allowance; the desktop 68px is unchanged. */
.theme-preview-board .bingo-board__cell {
  --cell-size: min(68px, calc((100vw - 220px) / 5));
}

.theme-preview-tracker {
  margin-top: 12px;
}

/* -- Token rows ------------------------------------------------------------- */
.token-group-title {
  margin: 0 0 8px;
  color: var(--highlight);
  font-size: 0.95rem;
}

.token-rows {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 14px 18px;
}

/* The kit's parts on each surface, side by side. */
.theme-preview-kit {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
}

.theme-preview-surface {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--kit-hairline);
}

.theme-preview-title {
  color: var(--kit-highlight);
}

.theme-preview-tones {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.theme-preview-tone--error {
  color: var(--kit-danger);
}

.theme-preview-tone--success {
  color: var(--kit-success);
}

.theme-preview-tone--warning {
  color: var(--kit-warning);
}

/* Stand-ins for what floats over a page, which would open outside the preview. */
.theme-preview-option {
  align-self: stretch;
  padding: 8px 12px;
  background: color-mix(in srgb, var(--kit-surface-raised) 88%, var(--kit-accent));
}

.theme-preview-note {
  padding: 4px 10px;
  background: var(--kit-text);
  color: var(--kit-surface);
}

.theme-preview-messages {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

/* "Find in preview" flash - a pulsing outline drawing the eye to the element. */
.theme-preview-flash {
  animation: theme-preview-flash 1.6s ease-out;
  border-radius: 0;
}

@keyframes theme-preview-flash {
  0%,
  100% {
    outline: 2px solid transparent;
    outline-offset: 2px;
  }

  15%,
  55% {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 35%, transparent);
  }
}

/* -- WCAG compliance report ------------------------------------------------ */
.wcag-verdict {
  margin-left: 0.5em;
  font-size: 0.8rem;
  font-weight: 700;
  padding: 2px 10px;
  color: var(--text-on-fill);
}

.wcag-verdict--aaa {
  background: var(--success);
}

.wcag-verdict--aa {
  background: var(--warning);
  color: #1f1a06;
}

.wcag-verdict--fail {
  background: var(--danger);
}

.wcag-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.wcag-summary {
  margin: 0;
  font-size: 0.88rem;
  color: var(--text);
}

.wcag-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.wcag-heading {
  margin: 0;
  font-size: 0.82rem;
}

.wcag-heading--error {
  color: var(--kit-danger);
}

.wcag-heading--warn {
  color: var(--kit-warning);
}

.wcag-count {
  margin: 0;
  font-size: 0.8rem;
  color: var(--text-muted);
}
</style>
