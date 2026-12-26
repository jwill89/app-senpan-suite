<script setup lang="ts">
/**
 * Admin Game tab - "New Game" setup (pattern picker + game details) when no
 * game is active, and the live "Current Game" controls (draw, countdown, last
 * drawn, patterns, winners, frequent winners, called numbers) once started.
 */
import { onBeforeUnmount, onMounted, computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { KitButton, KitDisclosure, KitFormField, KitSelect } from '@jwill89/shared-components-vue'
import CalledNumbers from '@/components/common/CalledNumbers.vue'
import PatternMini from '@/components/common/PatternMini.vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import PatternPicker from '@/components/common/ui/PatternPicker.vue'
import {
  DRAW_DELAY_OPTIONS,
  AUTO_INTERVAL_OPTIONS,
  DEFAULT_AUTO_INTERVAL,
  autoIntervalLabel,
  patternColumns,
} from '@/lib/constants'
import { parseServerTimestamp } from '@/lib/datetime'
import { primeAudio, playWinnerChime } from '@/lib/sound'
import { useGameStore } from '@/stores/game'
import { useCardsStore } from '@/stores/cards'
import { usePatternsStore } from '@/stores/patterns'
import { usePresetsStore } from '@/stores/presets'
import { useYoeverStore } from '@/stores/yoever'

const router = useRouter()
const game = useGameStore()
// Which BINGO columns this game can draw from (undefined when no game is active ->
// no dimming). Columns no active pattern uses get a dim overlay in the Called
// Numbers panel, since no number in them will be called this game.
const calledActiveColumns = computed(() =>
  game.currentGame ? patternColumns(game.currentGame.patterns) : undefined,
)
const cards = useCardsStore()
const patterns = usePatternsStore()
const presets = usePresetsStore()
const yoever = useYoeverStore()

// Currently-selected preset in the "Start from a preset" picker (v-model).
const selectedPresetId = ref<number | null>(null)

/**
 * Applies a saved preset to the new-game form: pre-selects its win patterns
 * (skipping any that were since deleted) and fills in its game details. The
 * admin can still tweak the selection before starting.
 */
function applyPreset(): void {
  const preset = presets.presets.find((p) => p.id === selectedPresetId.value)
  if (!preset) {
    return
  }
  const validIds = new Set(patterns.patterns.map((p) => p.id))
  game.selectedPatternIds = preset.patternIds.filter((id) => validIds.has(id))
  game.gameDetails = preset.gameDetails || ''
  // Pre-fill the auto-draw controls from the preset (the admin can still tweak
  // them before starting; adjusting here never writes back to the preset).
  game.newGameAuto = preset.auto
  game.newGameAutoInterval = preset.autoInterval || DEFAULT_AUTO_INTERVAL
  void game.saveGameDetails()
}

/** Live "Time Between Calls" selector for the active game (writes through the
 *  optimistic setAutoInterval action). */
const liveAutoInterval = computed({
  get: () => game.currentGame?.autoInterval ?? DEFAULT_AUTO_INTERVAL,
  set: (v: number) => {
    void game.setAutoInterval(v)
  },
})

// -- Elapsed-game clock (admin-only, Current Game view) ----------------------
// Ticks once a second while this tab is mounted; the start time comes from the
// game state's `createdAt` (stored as UTC), so it stays accurate across
// refreshes and for multiple admins.
const now = ref(Date.now())
let clockTimer: ReturnType<typeof setInterval> | null = null

/** Live elapsed-time string (H:MM:SS / MM:SS) since the game started. */
const elapsedTime = computed(() => {
  const start = game.currentGame?.createdAt ? parseServerTimestamp(game.currentGame.createdAt) : NaN
  if (!Number.isFinite(start)) {
    return ''
  }
  const secs = Math.max(0, Math.floor((now.value - start) / 1000))
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
})

/** Player name for a winning card id (shown under the winner chip). */
function playerNameFor(id: string): string | undefined {
  return cards.cards.find((c) => c.id === id)?.playerName
}

/** The times a game that draws its own numbers may leave between them. */
const INTERVALS = AUTO_INTERVAL_OPTIONS.map((value) => ({ value, label: autoIntervalLabel(value) }))

const delayLabel = (s: number): string => (s === 0 ? 'Instant' : `${s}s Delay`)

/** Toggles the winner-sound alert; enabling primes audio and plays a sample. */
function toggleWinnerSound(): void {
  const next = !game.winnerSoundEnabled
  game.setWinnerSoundEnabled(next)
  if (next) {
    primeAudio()
    playWinnerChime()
  }
}

/** Jump to the Patterns tab (from the "no patterns yet" hint). */
function goToPatterns(): void {
  void router.push({ name: 'admin-bingo-patterns' })
}

/** Toggles the "It's Yoever" reaction on/off for all players (server-side). */
function toggleYoever(): void {
  void game.setYoeverEnabled(!game.currentGame?.yoeverEnabled)
}

/** Toggles the server-side automatic-draw loop for the current game. */
function toggleAuto(): void {
  void game.setAutoEnabled(!game.currentGame?.autoEnabled)
}

/**
 * Master local toggle: whether *this admin* sees the reaction on their screen.
 * "Show effect" governs the sound too - turning it off also mutes the sound (and
 * disables that sub-toggle); turning it on re-enables the sound.
 */
function toggleYoeverForMe(): void {
  yoever.toggleShowEffects()
}

/**
 * Toggles whether this admin hears the reaction sound locally - only while the
 * effect is shown. Independent of the main sound options; enabling it is the
 * audio-unlocking gesture so the sound can play on the next trigger.
 */
function toggleYoeverSoundForMe(): void {
  yoever.toggleSound()
  if (yoever.soundEnabled) {
    primeAudio()
  }
}

// Keyboard shortcut: Space (or Enter) draws the next number during an active
// game - speeds up calling a fast game. Ignored while typing in a form field,
// while a draw is already in flight, or during the inter-draw countdown.
function onKeydown(e: KeyboardEvent): void {
  if (e.key !== ' ' && e.key !== 'Enter') {
    return
  }
  if (!game.currentGame || game.drawing || game.drawCountdown !== null) {
    return
  }
  // Never draw while a modal is open - the hotkey must not fire behind a dialog
  // (e.g. the winner-verify or a confirm modal opened over the game).
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
    return
  }
  // Don't hijack a focused form control or button - let it handle the key
  // itself (e.g. Enter on "End Game" should end, not draw; Space on a winner
  // chip should verify, not draw).
  const el = document.activeElement as HTMLElement | null
  const tag = el?.tagName
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    el?.isContentEditable ||
    // An open list holds the focus on its options, where these keys choose one.
    el?.closest('[role="listbox"]')
  ) {
    return
  }
  e.preventDefault()
  void game.drawNumber()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  if (presets.presets.length === 0) {
    void presets.loadPresets()
  }
  clockTimer = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (clockTimer) {
    clearInterval(clockTimer)
  }
})
</script>

<template>
  <div class="tab-body">
    <AdminPanel :title="game.adminGameLabel">
      <template #status>
        <span
          v-if="game.currentGame"
          class="live-badge"
          role="status"
          aria-label="Game in progress"
        >
          <span class="live-dot" aria-hidden="true"></span>Live
        </span>
        <span
          v-if="game.currentGame && elapsedTime"
          class="game-clock"
          role="timer"
          aria-live="off"
          :aria-label="`Game time elapsed: ${elapsedTime}`"
          title="Time elapsed since the game started"
        >
          <font-awesome-icon :icon="['fad', 'clock']" /> {{ elapsedTime }}
        </span>
      </template>

      <!-- No active game -> start one -->
      <div v-if="!game.currentGame" class="game-setup">
        <div v-if="patterns.patterns.length === 0" class="mb-12">
          <p class="text-muted mb-8">Create some win patterns first.</p>
          <KitButton variant="success" size="small" @click="goToPatterns">
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> Create a
            Pattern
          </KitButton>
        </div>
        <div v-else>
          <!-- Start from a saved preset (auto-fills patterns + details) -->
          <div v-if="presets.presets.length" class="flex-toolbar mb-12">
            <KitFormField v-slot="field" label="Start from a preset" class="manager-filter">
              <KitSelect
                v-bind="field"
                :model-value="selectedPresetId ?? 0"
                :options="[
                  { value: 0, label: 'None' },
                  ...presets.presets.map((p) => ({ value: p.id, label: p.name })),
                ]"
                @update:model-value="selectedPresetId = $event || null"
              />
            </KitFormField>
            <KitButton
              variant="primary"
              size="small"
              :disabled="selectedPresetId === null"
              title="Apply this preset's patterns and game details"
              @click="applyPreset"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template> Apply
              Preset
            </KitButton>
          </div>

          <p class="text-muted mb-12">Select one or more win patterns:</p>

          <PatternPicker v-model="game.selectedPatternIds" />

          <KitFormField
            v-slot="field"
            label="Game Details"
            hint="Shown to the players beside the game."
            class="mb-20"
            group
          >
            <MarkdownEditor
              v-bind="field"
              v-model="game.gameDetails"
              placeholder="The rules and the prizes"
              @blur="game.saveGameDetails()"
            />
          </KitFormField>

          <!-- Auto-draw setup: toggle on, then pick how often numbers are drawn -->
          <div class="mb-20">
            <OptionRow
              v-model="game.newGameAuto"
              label="Auto-draw numbers"
              hint="The game draws its own numbers once it starts."
            />
            <div v-if="game.newGameAuto" class="option-fields">
              <KitFormField
                v-slot="field"
                label="Time Between Calls"
                hint="Each draw still respects the player delay, and auto-draw turns off at half-time and when a winner is found."
              >
                <KitSelect v-bind="field" v-model="game.newGameAutoInterval" :options="INTERVALS" />
              </KitFormField>
            </div>
          </div>

          <KitButton
            variant="primary"
            size="large"
            :loading="game.starting"
            :disabled="game.selectedPatternIds.length === 0 || game.starting"
            @click="game.startGame()"
          >
            Start Game
            <span v-if="game.selectedPatternIds.length" class="opacity-85">
              ({{ game.selectedPatternIds.length }} selected)
            </span>
          </KitButton>
        </div>
      </div>

      <!-- Active game -->
      <div v-else class="game-active">
        <div class="draw-area">
          <div class="draw-controls">
            <KitButton
              variant="primary"
              size="large"
              :loading="game.drawing"
              :disabled="game.drawCountdown !== null || game.drawing"
              @click="game.drawNumber()"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'circle-dot']" /></template> Draw
              Number
            </KitButton>
            <KitSelect
              v-model="game.drawDelay"
              aria-label="Draw delay"
              class="delay-select"
              :options="DRAW_DELAY_OPTIONS.map((s) => ({ value: s, label: delayLabel(s) }))"
              @update:model-value="game.persistDrawDelay()"
            />
            <KitButton
              variant="warning"
              size="large"
              :loading="game.ending"
              @click="game.endGame()"
            >
              End Game
            </KitButton>
          </div>

          <p class="text-muted text-xs mt-8">
            Tip: press <kbd>Space</kbd> to draw the next number.
          </p>

          <!-- Countdown / Sent indicator -->
          <div v-if="game.drawCountdown !== null" class="draw-countdown">
            <div class="countdown-ring">
              <span class="countdown-number">{{ game.drawCountdown }}</span>
            </div>
            <span class="countdown-label">Sending to players...</span>
          </div>
          <div v-else-if="game.drawSent" class="draw-sent">
            <span class="sent-icon"><font-awesome-icon :icon="['fad', 'circle-check']" /></span>
            <span class="sent-label">Sent to players!</span>
          </div>

          <!-- Auto-draw, "It's Yoever" and the winner sound, folded so the controls a game is
               run by stay in front. -->
          <KitDisclosure class="game-settings">
            <template #summary>
              <font-awesome-icon :icon="['fad', 'gear']" /> Game Settings
            </template>
            <div class="game-settings-body">
              <!-- Switches the loop on or off and sets its interval mid-game; it never writes
                   back to a preset. -->
              <section>
                <h3 class="section-heading">Auto-Draw</h3>
                <div class="option-list">
                  <OptionRow
                    :model-value="game.currentGame.autoEnabled"
                    label="Draw numbers automatically"
                    hint="The game draws its own numbers."
                    @update:model-value="toggleAuto"
                  />
                  <KitFormField v-slot="field" label="Time Between Calls">
                    <KitSelect v-bind="field" v-model="liveAutoInterval" :options="INTERVALS" />
                  </KitFormField>
                </div>
              </section>

              <!-- The reaction for every player, how often it has been set off, and what this
                   screen makes of it. -->
              <section>
                <h3 class="section-heading">It's Yoever</h3>
                <p class="yoever-count" title="Times It's Yoever has been triggered this game">
                  <font-awesome-icon :icon="['fad', 'megaphone']" /> Yoevers:
                  {{ game.currentGame.yoeverCount }}
                </p>
                <div class="option-list">
                  <OptionRow
                    :model-value="game.currentGame.yoeverEnabled"
                    label="On for all players"
                    hint="Anyone in the game can set it off."
                    @update:model-value="toggleYoever"
                  />
                  <OptionRow
                    :model-value="!yoever.muted"
                    label="Show it to me"
                    hint="The animation, on this screen only."
                    @update:model-value="toggleYoeverForMe"
                  />
                  <OptionRow
                    :model-value="!yoever.muted && yoever.soundEnabled"
                    :disabled="yoever.muted"
                    label="Play its sound for me"
                    :hint="
                      yoever.muted
                        ? 'Turn on Show it to me first.'
                        : 'On this screen only, at your sound volume.'
                    "
                    @update:model-value="toggleYoeverSoundForMe"
                  />
                </div>
              </section>

              <!-- An admin-only chime when a draw produces a new winner. -->
              <section>
                <h3 class="section-heading">Sound</h3>
                <div class="option-list">
                  <OptionRow
                    :model-value="game.winnerSoundEnabled"
                    label="Winner sound"
                    hint="A chime on this screen when a draw makes a winner."
                    @update:model-value="toggleWinnerSound"
                  />
                </div>
              </section>
            </div>
          </KitDisclosure>
        </div>

        <!-- Two-column layout, mirroring the player board: called numbers (with
             the last-drawn announcement) on the left, winners/details/patterns
             on the right. -->
        <div class="game-active-columns">
          <!-- Left column: last drawn + called numbers, in one framed box -->
          <div class="game-active-left">
            <div class="called-combined">
              <template v-if="game.lastDrawn">
                <div class="last-called">
                  <span class="last-called-label">Last Called</span>
                  <div class="last-called-row">
                    <span class="last-called-flourish" aria-hidden="true"></span>
                    <div :key="game.lastDrawn.callOrder" class="last-drawn last-drawn--pop">
                      <span class="letter">{{ game.lastDrawn.letter }}</span>
                      <span class="number">{{ game.lastDrawn.number }}</span>
                    </div>
                    <span
                      class="last-called-flourish last-called-flourish--right"
                      aria-hidden="true"
                    ></span>
                  </div>
                </div>
                <hr class="called-divider" />
              </template>

              <CalledNumbers
                :count="game.currentGame.calledNumbers.length"
                :is-called="game.isCalledAdmin"
                :active-columns="calledActiveColumns"
              />
            </div>
          </div>

          <!-- Right column: winners, then game details, then active patterns -->
          <div class="game-active-right">
            <div v-if="game.winners.length" class="winners-panel">
              <h2><font-awesome-icon :icon="['fad', 'trophy']" /> Winning Cards</h2>
              <p class="text-muted text-xs mb-8">Click a card ID to verify</p>
              <div class="winner-chips">
                <button
                  v-for="w in game.winners"
                  :key="w"
                  type="button"
                  class="winner-chip winner-chip-btn"
                  @click="game.viewWinner(w)"
                >
                  {{ w }}
                  <small v-if="playerNameFor(w)" class="winner-chip-note">
                    {{ playerNameFor(w) }}
                  </small>
                </button>
              </div>
            </div>

            <div v-if="game.frequentWinners.length" class="frequent-winners-panel">
              <h2>
                <font-awesome-icon :icon="['fad', 'triangle-exclamation']" /> Frequent Winners (3+
                in 12h)
              </h2>
              <div class="frequent-winner-chips">
                <span v-for="fw in game.frequentWinners" :key="fw.playerName" class="winner-chip">
                  {{ fw.playerName }} ({{ fw.winCount }})
                </span>
              </div>
            </div>

            <MarkdownText v-if="game.gameDetails" class="game-details" :source="game.gameDetails" />

            <div class="patterns-panel">
              <h2>Active Win Patterns</h2>
              <div class="pattern-cards">
                <div v-for="(p, i) in game.currentGame.patterns" :key="i" class="pattern-card">
                  <PatternMini :pattern-data="p.patternData" />
                  <span>{{ p.name }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AdminPanel>
  </div>
</template>

<style scoped>
/* Set within the draw area, whose words are centered. */
.game-settings {
  max-width: 720px;
  margin: 16px auto 0;
  text-align: left;
  border: 1px solid var(--control-border);
  border-radius: var(--radius);
  background: var(--panel-raised-bg);
}

.game-settings-body {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.yoever-count {
  margin-bottom: 8px;
  font-size: 0.9rem;
  color: var(--text-muted);
}
</style>
