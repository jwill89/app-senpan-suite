<script setup lang="ts">
/**
 * Admin History tab (admin only): who changed accounts, permissions and settings, and
 * what changed, newest first. Read only; the admin store loads it.
 */
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import DataTable, { type DataColumn } from '@/components/common/ui/DataTable.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import PaginationBar from '@/components/common/ui/PaginationBar.vue'
import type { HistoryEntry } from '@/api/client'
import { formatServerTimestamp } from '@/lib/datetime'
import { useHistoryStore } from '@/stores/history'

const history = useHistoryStore()

const columns: DataColumn[] = [
  { key: 'at', label: 'When', sortable: false },
  { key: 'by', label: 'Who', sortable: false },
  { key: 'action', label: 'What', sortable: false },
  { key: 'changes', label: 'Changes', sortable: false },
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
      <LoadingSpinner
        v-if="history.loading && history.entries.length === 0"
        block
        label="Loading the history..."
      />
      <template v-else>
        <DataTable :columns="columns" :rows="history.entries" row-key="id">
          <template #cell-at="{ row }">{{ formatServerTimestamp(row.at) }}</template>
          <template #cell-by="{ row }">
            <span v-if="row.by" class="code-highlight">{{ row.by }}</span>
            <span v-else class="text-muted">Server command line</span>
            <span v-if="row.byToken" class="text-muted text-xs"> with an access token</span>
          </template>
          <template #cell-action="{ row }">
            {{ ACTIONS[row.action] }}<template v-if="subject(row)">: {{ subject(row) }}</template>
          </template>
          <template #cell-changes="{ row }">
            <ul v-if="row.changes.length" class="history-changes">
              <li v-for="change in row.changes" :key="change.field">
                {{ fieldLabel(change.field) }}:
                <span class="text-muted">{{ change.before || 'nothing' }}</span> to
                {{ change.after || 'nothing' }}
              </li>
            </ul>
            <template v-else>-</template>
          </template>
          <template #empty>
            <EmptyState v-if="!history.loading" text="No changes recorded yet." />
          </template>
        </DataTable>
        <PaginationBar
          class="mt-12"
          :page="history.page"
          :total-pages="history.totalPages"
          @go="(p: number) => history.load(p)"
        />
      </template>
    </AdminPanel>
  </div>
</template>

<style scoped>
.history-changes {
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-wrap: anywhere;
}
</style>
