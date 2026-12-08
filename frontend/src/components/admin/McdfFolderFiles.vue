<script setup lang="ts">
/**
 * One folder's MCDFs on the MCDF Library page: a table of each with its screenshot's
 * thumbnail (the server's copy, so it shows while OneDrive is away), its name and size,
 * when it arrived, the upload link it came through and its comment, and Download and
 * Delete at the row's end. The thumbnail opens the full screenshot, read from OneDrive
 * through the server.
 */
import { computed, ref } from 'vue'
import ImageLightbox from '@/components/common/ImageLightbox.vue'
import DataTable, { type DataColumn } from '@/components/common/ui/DataTable.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import type { McdfFile, McdfFolder } from '@/api/client'
import { API_V1_BASE } from '@/lib/api'
import { formatServerTimestamp } from '@/lib/datetime'
import { formatSize } from '@/lib/format'
import { useMcdfStore } from '@/stores/mcdf'

const props = defineProps<{
  folder: McdfFolder
  /** The page's search: a file's name, its link's label or its comment. */
  search: string
}>()

const mcdf = useMcdfStore()

const columns: DataColumn[] = [
  { key: 'screenshot', label: 'Screenshot', width: '112px', noExport: true },
  { key: 'name', label: 'MCDF', sortable: true },
  { key: 'uploadedAt', label: 'Uploaded', sortable: true, width: '190px' },
  { key: 'via', label: 'Via', sortable: true, width: '160px' },
  { key: 'comment', label: 'Comment' },
  { key: 'actions', label: '', align: 'right', noExport: true },
]

function matches(f: McdfFile, query: string): boolean {
  const q = query.trim().toLowerCase()
  return [f.name, f.via, f.comment].some((s) => s.toLowerCase().includes(q))
}

const filtered = computed(() => {
  const q = props.search.trim()
  // A search that names the folder shows all of it.
  if (!q || props.folder.name.toLowerCase().includes(q.toLowerCase())) {
    return props.folder.files
  }
  return props.folder.files.filter((f) => matches(f, q))
})

const fileUrl = (f: McdfFile, what: 'thumbnail' | 'screenshot' | 'download'): string =>
  `${API_V1_BASE}/mcdf-files/${String(f.id)}/${what}`

const viewing = ref<McdfFile | null>(null)
</script>

<template>
  <div>
    <DataTable
      :columns="columns"
      :rows="filtered"
      row-key="id"
      :default-sort="{ key: 'uploadedAt', dir: 'desc' }"
    >
      <template #cell-screenshot="{ row }">
        <button
          v-if="row.hasThumbnail && row.hasScreenshot && mcdf.available"
          type="button"
          class="zoom-thumb"
          :aria-label="`Open the screenshot of ${row.name}`"
          @click="viewing = row"
        >
          <img :src="fileUrl(row, 'thumbnail')" class="mcdf-folder-files-thumb" alt="" />
        </button>
        <img
          v-else-if="row.hasThumbnail"
          :src="fileUrl(row, 'thumbnail')"
          class="mcdf-folder-files-thumb"
          :alt="`The screenshot of ${row.name}`"
        />
        <span v-else class="media-empty mcdf-folder-files-thumb" title="No screenshot">
          <font-awesome-icon :icon="['fad', 'image']" />
        </span>
      </template>
      <template #cell-name="{ row }">
        <strong class="mcdf-folder-files-name">{{ row.name }}</strong>
        <span class="text-muted text-xs">{{ formatSize(row.mcdfBytes) }}</span>
      </template>
      <template #cell-uploadedAt="{ row }">
        <span class="text-sm">{{ formatServerTimestamp(row.uploadedAt) }}</span>
      </template>
      <template #cell-via="{ row }">
        <span class="text-sm">{{ row.via }}</span>
        <span v-if="row.linkId === null" class="text-muted text-xs"> (revoked)</span>
      </template>
      <template #cell-comment="{ row }">
        <span class="mcdf-folder-files-comment text-sm">{{ row.comment }}</span>
      </template>
      <template #cell-actions="{ row }">
        <div class="row-actions">
          <a
            v-if="mcdf.available"
            :href="fileUrl(row, 'download')"
            class="btn-view btn-sm"
            :aria-label="`Download ${row.name}`"
            title="Download"
          >
            <font-awesome-icon :icon="['fas', 'download']" />
          </a>
          <button
            type="button"
            class="btn-danger btn-sm"
            :aria-label="`Delete ${row.name}`"
            title="Delete"
            :disabled="!mcdf.available"
            @click="mcdf.deleteFile(row)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </button>
        </div>
      </template>
      <template #empty>
        <EmptyState v-if="folder.files.length" text="No MCDFs in this folder match the search." />
        <EmptyState
          v-else
          text="No MCDFs yet."
          hint="Make an upload link for this folder from Links, and send it to whoever has the MCDF."
        />
      </template>
    </DataTable>

    <ImageLightbox
      v-if="viewing"
      :src="fileUrl(viewing, 'screenshot')"
      :alt="`The screenshot of ${viewing.name}`"
      :label="`The screenshot of ${viewing.name}`"
      @close="viewing = null"
    >
      <p class="m-0">
        <strong>{{ viewing.name }}</strong>
      </p>
    </ImageLightbox>
  </div>
</template>

<style scoped>
.mcdf-folder-files-thumb {
  display: block;
  width: 96px;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: var(--radius-media);
}

.mcdf-folder-files-name {
  display: block;
  overflow-wrap: anywhere;
}

/* The uploader's comment keeps its line breaks. */
.mcdf-folder-files-comment {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
</style>
