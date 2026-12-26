<script setup lang="ts">
/**
 * Admin Server Logs tab (admin-only) - a live-tailing viewer over the backend's
 * structured JSON log.
 *
 * On mount it loads a filtered snapshot from `GET /api/v1/logs`; while open, each
 * new server log line arrives on the admin's live stream (`log` event) and is
 * prepended by the logs store. Common HTTP-request fields (method, status,
 * duration, ip, path) are promoted to typed, colored columns; every field shows as
 * JSON under a row that is opened. The search and the level are the server's to
 * answer, over the whole log, so the table shows what it is given; the "Debug" toggle flips the server's runtime level live and
 * "Live" pauses the feed for inspection.
 */
import { onMounted, ref } from 'vue'
import {
  KitButton,
  KitDataTable,
  KitFormField,
  KitSelect,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import { useLogsStore, type LogLevelFilter, type LogRow } from '@/stores/logs'

const logs = useLogsStore()

/** The levels the view can start from. */
const LEVELS: { value: LogLevelFilter; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'debug', label: 'Debug+' },
  { value: 'info', label: 'Info+' },
  { value: 'warn', label: 'Warn+' },
  { value: 'error', label: 'Error' },
]

const page = ref(1)
const perPage = ref(50)
/** The rows opened to show their fields. */
const expanded = ref<(string | number)[]>([])
function resetToFirstPage(): void {
  page.value = 1
}

// Debounce the text search so typing doesn't refetch on every keystroke.
let searchTimer: ReturnType<typeof setTimeout> | undefined
function onQueryInput(): void {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    logs.applyFilters()
    resetToFirstPage()
  }, 300)
}
function onLevelChange(): void {
  logs.applyFilters()
  resetToFirstPage()
}

// -- Field accessors (fields is a free-form map; coerce safely) ----------------
function valueOf(row: LogRow, key: string): unknown {
  return row.fields?.[key]
}
function fieldStr(row: LogRow, key: string): string {
  const v = valueOf(row, key)
  if (v == null) {
    return ''
  }
  if (typeof v === 'string') {
    return v
  }
  if (typeof v === 'number' || typeof v === 'boolean') {
    return String(v)
  }
  return JSON.stringify(v)
}
function fieldNum(row: LogRow, key: string): number | null {
  const v = valueOf(row, key)
  if (typeof v === 'number') {
    return v
  }
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) {
    return Number(v)
  }
  return null
}

/** HTTP method label; a line logged for the `/api/ws` path reads as "WS". */
function methodLabel(row: LogRow): string {
  const m = fieldStr(row, 'method')
  if (!m) {
    return ''
  }
  return fieldStr(row, 'path') === '/api/ws' ? 'WS' : m
}
function methodClass(row: LogRow): string {
  const m = methodLabel(row)
  return m ? `log-method log-method--${m.toLowerCase()}` : ''
}
function statusClass(status: number): string {
  if (status >= 500) {
    return 'log-status log-status--5xx'
  }
  if (status >= 400) {
    return 'log-status log-status--4xx'
  }
  if (status >= 300) {
    return 'log-status log-status--3xx'
  }
  if (status >= 200) {
    return 'log-status log-status--2xx'
  }
  return 'log-status'
}

/** Nanoseconds -> compact human duration. */
function formatDuration(ns: number | null): string {
  if (ns == null) {
    return ''
  }
  if (ns < 1000) {
    return `${ns}ns`
  }
  if (ns < 1_000_000) {
    return `${(ns / 1000).toFixed(0)}µs`
  }
  if (ns < 1_000_000_000) {
    return `${(ns / 1_000_000).toFixed(1)}ms`
  }
  return `${(ns / 1_000_000_000).toFixed(2)}s`
}

/** Compact HH:MM:SS.mmm for the row; full ISO timestamp on hover. */
function shortTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) {
    return iso
  }
  return (
    d.toLocaleTimeString(undefined, { hour12: false }) +
    '.' +
    String(d.getMilliseconds()).padStart(3, '0')
  )
}

/** Message shown in the Message column - blank for the redundant "http request"
 *  label (its method/path/status carry the info), otherwise the msg. */
function messageText(row: LogRow): string {
  return row.message === 'http request' ? '' : row.message
}

/** Who made the request: the account username, else a verified-bot name, else
 *  empty (anonymous). `auth` (session|token|bot|anon) drives the styling. */
function actorLabel(row: LogRow): string {
  return fieldStr(row, 'user') || fieldStr(row, 'bot')
}
function actorClass(row: LogRow): string {
  const auth = fieldStr(row, 'auth')
  return auth ? `actor actor-${auth}` : 'actor'
}

const PROMOTED = new Set(['method', 'path', 'status', 'ip', 'duration', 'auth', 'user', 'bot'])
/** Inline preview of the non-promoted fields (full set on expand). */
function extraFieldsPreview(row: LogRow): string {
  if (!row.fields) {
    return ''
  }
  return Object.entries(row.fields)
    .filter(([k]) => !PROMOTED.has(k))
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join('  ')
}

function levelClass(level: string): string {
  const l = level.toUpperCase()
  if (l === 'ERROR') {
    return 'log-level log-level--error'
  }
  if (l === 'WARN' || l === 'WARNING') {
    return 'log-level log-level--warn'
  }
  if (l === 'DEBUG') {
    return 'log-level log-level--debug'
  }
  return 'log-level log-level--info'
}

const columns: KitColumn<LogRow>[] = [
  {
    key: 'time',
    label: 'Time',
    rowHeader: true,
    width: '8rem',
    text: (row) => shortTime(row.time),
  },
  { key: 'level', label: 'Level', width: '5rem' },
  { key: 'method', label: 'Method', width: '6rem', text: methodLabel },
  { key: 'status', label: 'Status', width: '5rem', text: (row) => fieldStr(row, 'status') },
  {
    key: 'dur',
    label: 'Took',
    width: '6rem',
    text: (row) => formatDuration(fieldNum(row, 'duration')),
  },
  { key: 'ip', label: 'IP', width: '9rem', text: (row) => fieldStr(row, 'ip') },
  { key: 'user', label: 'User', width: '8rem', text: (row) => actorLabel(row) || '-' },
  { key: 'msg', label: 'Path / Message', text: (row) => fieldStr(row, 'path') || row.message },
]

onMounted(() => void logs.load())
</script>

<template>
  <!-- `logs-tab` scopes the diagnostic hue palette declared in <style> below. -->
  <div class="tab-body logs-tab">
    <AdminPanel title="Server Logs" :icon="['fad', 'clipboard-clock']">
      <p v-if="logs.truncated" class="text-muted text-xs mb-12">
        Showing the most recent lines; older history is in the rotated log files
        <code v-if="logs.file">({{ logs.file }})</code>.
      </p>

      <KitDataTable
        v-model:search="logs.query"
        v-model:page="page"
        v-model:page-size="perPage"
        v-model:expanded="expanded"
        :rows="logs.entries"
        :columns="columns"
        row-key="_id"
        label="Log entries"
        searchable
        search-label="Search the log"
        :matches="() => true"
        :count-text="(shown) => `${shown} shown`"
        :page-sizes="[25, 50, 100, 200]"
        detail-label="Fields"
        resizable
        stack-below="56rem"
        class="log-table"
        :loading="logs.loading"
        loading-label="Loading logs..."
        empty-title="No log entries"
        empty-message="None match the level and the search."
        @update:search="onQueryInput"
      >
        <template #toolbar>
          <KitFormField v-slot="field" label="Show" class="log-show">
            <KitSelect
              v-bind="field"
              v-model="logs.level"
              :options="LEVELS"
              @update:model-value="onLevelChange"
            />
          </KitFormField>
          <KitButton
            :pressed="logs.live"
            :title="logs.live ? 'Pause live tail' : 'Resume live tail'"
            @click="logs.toggleLive()"
          >
            <template #icon
              ><font-awesome-icon :icon="['fas', logs.live ? 'pause' : 'play']"
            /></template>
            Live
          </KitButton>
          <KitButton
            :pressed="logs.serverLevel === 'debug'"
            :disabled="logs.settingLevel"
            :title="
              logs.serverLevel === 'debug'
                ? 'Server-wide DEBUG logging is ON - click to turn off'
                : 'Turn on server-wide DEBUG logging (live, no restart)'
            "
            @click="logs.setDebug(logs.serverLevel !== 'debug')"
          >
            <template #icon><font-awesome-icon :icon="['fad', 'bug']" /></template>
            Debug
          </KitButton>
          <KitButton title="Clear the view" @click="logs.clear()">
            <template #icon><font-awesome-icon :icon="['fas', 'eraser']" /></template> Clear
          </KitButton>
        </template>
        <template #cell-time="{ row }">
          <span class="log-time" :title="row.time">{{ shortTime(row.time) }}</span>
        </template>
        <template #cell-level="{ row }">
          <span :class="levelClass(row.level)">{{ row.level || '-' }}</span>
        </template>
        <template #cell-method="{ row }">
          <span v-if="methodLabel(row)" :class="methodClass(row)">{{ methodLabel(row) }}</span>
        </template>
        <template #cell-status="{ row }">
          <span
            v-if="fieldNum(row, 'status') !== null"
            :class="statusClass(fieldNum(row, 'status')!)"
            >{{ fieldNum(row, 'status') }}</span
          >
        </template>
        <template #cell-dur="{ row }">
          <span class="log-dur">{{ formatDuration(fieldNum(row, 'duration')) }}</span>
        </template>
        <template #cell-ip="{ row }">
          <span class="log-ip">{{ fieldStr(row, 'ip') }}</span>
        </template>
        <template #cell-user="{ row }">
          <span :class="actorClass(row)" :title="fieldStr(row, 'auth')">{{
            actorLabel(row) || '-'
          }}</span>
        </template>
        <template #cell-msg="{ row }">
          <span v-if="fieldStr(row, 'path')" class="log-path">{{ fieldStr(row, 'path') }}</span>
          <span v-if="messageText(row)" class="log-msg-text">{{ messageText(row) }}</span>
          <span
            v-if="!expanded.includes(row._id) && extraFieldsPreview(row)"
            class="log-fields-preview"
            >{{ extraFieldsPreview(row) }}</span
          >
        </template>
        <template #detail="{ row }">
          <pre class="log-detail">{{
            JSON.stringify({ time: row.time, ...row.fields }, null, 2)
          }}</pre>
        </template>
      </KitDataTable>
    </AdminPanel>
  </div>
</template>

<style scoped>
.log-show {
  width: 9rem;
}

.log-table {
  font-size: 0.85rem;
}

.log-time,
.log-dur,
.log-ip {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--text-muted);
  font-family: ui-monospace, monospace;
  font-size: 0.78rem;
}

.actor {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: inline-block;
  max-width: 100%;
  font-size: 0.78rem;
}

/* Anonymous rows fade the "-"; a verified bot is italic; a plugin token (token)
   auth and admin (session) auth read as normal account names. */
.actor-anon {
  color: var(--text-muted);
}

.actor-bot {
  font-style: italic;
  color: var(--text-muted);
}

.log-path {
  font-family: ui-monospace, monospace;
  font-size: 0.8rem;
}

.log-msg-text {
  font-weight: 500;
  margin-left: 0.4rem;
}

.log-fields-preview {
  margin-left: 0.5rem;
  color: var(--text-muted);
  font-family: ui-monospace, monospace;
  font-size: 0.78rem;
  opacity: 0.85;
}

.log-detail {
  margin: 0;
  padding: 0.5rem 0.25rem;
  font-family: ui-monospace, monospace;
  font-size: 0.78rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* -- Diagnostic palette -----------------------------------------------------
   A log tailer needs severity and method to be scannable by hue, and the theme
   tokens can't supply that: --danger/--success are dark FILL colors meant to be
   paired with --text-on-fill, so using them as text would be near-invisible, and
   there is no blue/violet token at all. So the hue SEEDS below stay literal, the
   way syntax highlighting does.

   What they must not do is assume a dark background - themes are light or dark.
   Since themes are pure token swaps with no light/dark signal in CSS, every ink is
   anchored to `--text`: 38% of the final color is whatever the theme guarantees
   is readable on this surface, and the remaining 62% carries the hue. Readable on
   any ground, still obviously red/amber/green. */
.logs-tab {
  --log-ink: 62%;
  --log-red: color-mix(in srgb, #e53131 var(--log-ink), var(--text));
  --log-amber: color-mix(in srgb, #f5a623 var(--log-ink), var(--text));
  --log-blue: color-mix(in srgb, #4aa3df var(--log-ink), var(--text));
  --log-green: color-mix(in srgb, #2ecc71 var(--log-ink), var(--text));
  --log-orange: color-mix(in srgb, #e67e22 var(--log-ink), var(--text));
  --log-violet: color-mix(in srgb, #9b59b6 var(--log-ink), var(--text));
}

/* Levels. */
.log-level {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.log-level--error {
  color: var(--log-red);
}

.log-level--warn {
  color: var(--log-amber);
}

.log-level--info {
  color: var(--log-blue);
}

.log-level--debug {
  color: var(--text-muted);
}

/* Methods. */
.log-method {
  font-size: 0.68rem;
  font-weight: 700;
  font-family: ui-monospace, monospace;
}

.log-method--get {
  color: var(--log-blue);
}

.log-method--post {
  color: var(--log-green);
}

.log-method--put {
  color: var(--log-amber);
}

.log-method--patch {
  color: var(--log-orange);
}

.log-method--delete {
  color: var(--log-red);
}

.log-method--ws {
  color: var(--log-violet);
}

/* Status codes. */
.log-status {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  font-family: ui-monospace, monospace;
  font-size: 0.78rem;
}

.log-status--2xx {
  color: var(--log-green);
}

.log-status--3xx {
  color: var(--log-blue);
}

.log-status--4xx {
  color: var(--log-amber);
}

.log-status--5xx {
  color: var(--log-red);
}
</style>
