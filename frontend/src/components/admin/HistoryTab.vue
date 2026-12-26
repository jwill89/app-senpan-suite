<script setup lang="ts">
/**
 * Admin History tab (admin only): who changed accounts, permissions and settings, and
 * what changed, newest first. Read only; the admin store loads it.
 */
import { KitDataTable, type KitColumn } from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import type { HistoryEntry } from '@/api/client'
import { momentLabel } from '@/lib/datetime'
import { HISTORY_PAGE, useHistoryStore } from '@/stores/history'

const history = useHistoryStore()

const columns: KitColumn<HistoryEntry>[] = [
  { key: 'at', label: 'When', rowHeader: true, text: (entry) => momentLabel(entry.at) },
  { key: 'by', label: 'Who' },
  { key: 'action', label: 'What' },
  { key: 'changes', label: 'Changes' },
]

const ACTIONS: Record<HistoryEntry['action'], string> = {
  'account-made': 'Made an account',
  'account-changed': 'Changed an account',
  'account-deleted': 'Deleted an account',
  'password-changed': 'Changed their password',
  'passkey-added': 'Added a passkey',
  'passkey-removed': 'Removed a passkey',
  'token-made': 'Made an access token',
  'token-revoked': 'Revoked their access token',
  'discord-link-made': 'Made a Discord link',
  'discord-linked': 'Linked their Discord account',
  'discord-unlinked': 'Unlinked a Discord account',
  'settings-changed': 'Changed the settings',
  'integrations-changed': 'Changed the integrations',
  'webhook-changed': 'Changed a webhook',
  'onedrive-connected': 'Connected OneDrive',
  'onedrive-disconnected': 'Disconnected OneDrive',
}

/** Field names that don't read well split into words. */
const FIELDS: Record<string, string> = {
  isActive: 'Active',
  isAdmin: 'Admin',
  webhookUrl: 'Webhook',
  googleFontsApiKey: 'Google Fonts key',
  aniListApiUrl: 'AniList address',
}

/** A field's name as people read it: `defaultDrawDelay` as "Default draw delay". */
function fieldLabel(field: string): string {
  const words = field.replace(/([A-Z])/g, ' $1').toLowerCase()
  return FIELDS[field] ?? words.charAt(0).toUpperCase() + words.slice(1)
}

/** What was changed, left out when it is the person who changed it. */
function subject(entry: HistoryEntry): string {
  return entry.subject === entry.by ? '' : entry.subject
}
</script>

<template>
  <div class="tab-body">
    <AdminPanel title="History" :icon="['fad', 'clock-rotate-left']">
      <p class="text-muted text-xs mb-12">
        Who changed accounts, permissions and settings. Only admins see this, and nobody can edit
        it. A password, key or webhook shows only that it changed.
      </p>
      <KitDataTable
        :rows="history.entries"
        :columns="columns"
        row-key="id"
        label="History"
        :total="history.total"
        :page="history.page"
        :page-size="HISTORY_PAGE"
        stack-below="44rem"
        :loading="history.loading"
        loading-label="Loading the history..."
        empty-title="No changes recorded yet"
        @update:page="history.load"
      >
        <template #cell-at="{ row }"><MomentText :text="momentLabel(row.at)" /></template>
        <template #cell-by="{ row }">
          <span v-if="row.by" class="code-highlight">{{ row.by }}</span>
          <span v-else class="text-muted">Server command line</span>
          <span v-if="row.byToken" class="text-muted text-xs"> with an access token</span>
        </template>
        <template #cell-action="{ row }">
          {{ ACTIONS[row.action] }}<template v-if="subject(row)">: {{ subject(row) }}</template>
        </template>
        <template #cell-changes="{ row }">
          <ul v-if="row.changes.length" class="list-stack">
            <li v-for="change in row.changes" :key="change.field">
              {{ fieldLabel(change.field) }}:
              <span class="text-muted">{{ change.before || 'nothing' }}</span> to
              {{ change.after || 'nothing' }}
            </li>
          </ul>
          <template v-else>-</template>
        </template>
      </KitDataTable>
    </AdminPanel>
  </div>
</template>
