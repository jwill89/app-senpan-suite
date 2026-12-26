<script setup lang="ts">
/**
 * One folder's MCDFs on the MCDF Library page: a table of each with its screenshot's
 * thumbnail (the server's copy, so it shows while OneDrive is away), its name and size,
 * when it arrived, the upload link it came through and its comment, and Download and
 * Delete at the row's end. The thumbnail opens the full screenshot, read from OneDrive
 * through the server.
 */
import { computed, ref } from 'vue'
import {
  KitButton,
  KitDataTable,
  KitIconButton,
  openLightbox,
  type KitColumn,
  type KitSort,
} from '@jwill89/shared-components-vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import type { McdfFile, McdfFolder } from '@/api/client'
import { API_V1_BASE } from '@/lib/api'
import { momentLabel } from '@/lib/datetime'
import { formatSize } from '@/lib/format'
import { useMcdfStore } from '@/stores/mcdf'
import { ACTIONS, momentColumn } from '@/lib/tables'

const props = defineProps<{
  folder: McdfFolder
  /** The page's search: a file's name, its link's label or its comment. */
  search: string
}>()

const mcdf = useMcdfStore()

const sort = ref<KitSort | null>({ key: 'uploadedAt', direction: 'descending' })

const columns: KitColumn<McdfFile>[] = [
  { key: 'screenshot', label: 'Screenshot', width: '8rem' },
  { key: 'name', label: 'MCDF', sortable: true, rowHeader: true },
  momentColumn('uploadedAt', 'Uploaded', (f) => f.uploadedAt),
  { key: 'via', label: 'Via', sortable: true },
  { key: 'comment', label: 'Comment' },
  ACTIONS,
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

/** Shows a file's screenshot as large as the window allows. */
function view(file: McdfFile): void {
  openLightbox([
    {
      src: fileUrl(file, 'screenshot'),
      alt: `The screenshot of ${file.name}`,
      caption: file.name,
    },
  ])
}
</script>

<template>
  <div>
    <KitDataTable
      v-model:sort="sort"
      :rows="filtered"
      :columns="columns"
      row-key="id"
      :label="`${folder.name}'s MCDFs`"
      stack-below="50rem"
      :empty-title="folder.files.length ? 'No MCDFs here match the search' : 'No MCDFs yet'"
      :empty-message="
        folder.files.length
          ? undefined
          : 'Make an upload link for this folder from Links, and send it to whoever has the MCDF.'
      "
    >
      <template #cell-screenshot="{ row }">
        <button
          v-if="row.hasThumbnail && row.hasScreenshot && mcdf.available"
          type="button"
          class="zoom-thumb"
          :aria-label="`Open the screenshot of ${row.name}`"
          @click="view(row)"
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
        <span class="mcdf-folder-files-name">{{ row.name }}</span>
        <span class="record-list__under">{{ formatSize(row.mcdfBytes) }}</span>
      </template>
      <template #cell-uploadedAt="{ row }">
        <MomentText :text="momentLabel(row.uploadedAt)" />
      </template>
      <template #cell-via="{ row }">
        {{ row.via }}
        <span v-if="row.linkId === null" class="record-list__under">Revoked</span>
      </template>
      <template #cell-comment="{ row }">
        <span class="mcdf-folder-files-comment">{{ row.comment }}</span>
      </template>
      <template #cell-actions="{ row }">
        <div class="record-buttons">
          <KitButton
            v-if="mcdf.available"
            :href="fileUrl(row, 'download')"
            size="small"
            :aria-label="`Download ${row.name}`"
            title="Download"
          >
            <font-awesome-icon :icon="['fas', 'download']" />
          </KitButton>
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Delete ${row.name}`"
            title="Delete"
            :disabled="!mcdf.available"
            @click="mcdf.deleteFile(row)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </div>
      </template>
    </KitDataTable>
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
