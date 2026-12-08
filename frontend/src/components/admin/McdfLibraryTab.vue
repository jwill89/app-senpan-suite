<script setup lang="ts">
/**
 * Admin MCDF Library (Atelier Yao -> MCDF Library): the Mare Synchronos files people
 * send through a folder's upload link, kept in the owner's OneDrive.
 *
 *   - the OneDrive panel: the connection, the daily check's outcome and the room used;
 *   - a search over folders, MCDFs, link labels and comments, and New Folder;
 *   - a fold per folder: its tally, Open Folder and Copy Folder Link (its view-only
 *     link in OneDrive), Links, Rename and Delete, and, open, a table of its MCDFs.
 *
 * The search and which folders are open live in the URL (`?q=`, `?open=3,5`), so a
 * reload or Back returns to the same view. A connection coming back from Microsoft lands
 * here with `?onedrive=`, said once and taken off. State and actions are the mcdf store's.
 */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import FoldSection from '@/components/common/ui/FoldSection.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import McdfFolderDialog from './McdfFolderDialog.vue'
import McdfFolderFiles from './McdfFolderFiles.vue'
import McdfLinksDialog from './McdfLinksDialog.vue'
import McdfOneDrivePanel from './McdfOneDrivePanel.vue'
import type { McdfFile, McdfFolder } from '@/api/client'
import { folderSummary, oneDriveResult, useMcdfStore } from '@/stores/mcdf'
import { useUiStore } from '@/stores/ui'

const mcdf = useMcdfStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()

function setQuery(change: Record<string, string | undefined>): void {
  void router.replace({ query: { ...route.query, ...change } })
}

const search = computed({
  get: () => (typeof route.query.q === 'string' ? route.query.q : ''),
  set: (q: string) => setQuery({ q: q || undefined }),
})

const open = computed(
  () =>
    new Set(
      String(route.query.open ?? '')
        .split(',')
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0),
    ),
)

function setOpen(ids: Set<number>): void {
  setQuery({ open: [...ids].sort((a, b) => a - b).join(',') || undefined })
}

function toggle(id: number): void {
  const next = new Set(open.value)
  if (!next.delete(id)) {
    next.add(id)
  }
  setOpen(next)
}

function fileMatches(f: McdfFile, q: string): boolean {
  return [f.name, f.via, f.comment].some((s) => s.toLowerCase().includes(q))
}

/** The folders the search finds: by their own name, or by an MCDF in them. */
const shown = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) {
    return mcdf.folders
  }
  return mcdf.folders.filter(
    (f) => f.name.toLowerCase().includes(q) || f.files.some((file) => fileMatches(file, q)),
  )
})

/** A folder's tally, or while searching, how many of its MCDFs match. */
function summaryOf(f: McdfFolder): string {
  const q = search.value.trim().toLowerCase()
  if (!q || f.name.toLowerCase().includes(q)) {
    return folderSummary(f)
  }
  const n = f.files.filter((file) => fileMatches(file, q)).length
  return `${String(n)} of ${String(f.files.length)} ${f.files.length === 1 ? 'file matches' : 'files match'}`
}

/** The folder dialog: 'new', a folder to rename, or closed. */
const naming = ref<'new' | McdfFolder | null>(null)
/** The folder whose links are open in their dialog. */
const linksFor = ref<number | null>(null)
const linksFolder = computed(() => mcdf.folders.find((f) => f.id === linksFor.value) ?? null)

/** A new folder opens, for its first upload link. */
function made(f: McdfFolder): void {
  naming.value = null
  setOpen(new Set([...open.value, f.id]))
  linksFor.value = f.id
}

onMounted(() => {
  const result = route.query.onedrive
  if (typeof result === 'string') {
    const said = oneDriveResult(result)
    if (said) {
      ui.notify(said.text, said.type)
    }
    setQuery({ onedrive: undefined })
  }
})
</script>

<template>
  <div>
    <ManagerView title="MCDF Library" :icon="['fad', 'clothes-hanger']">
      <template #actions>
        <button
          type="button"
          class="btn-confirm btn-sm"
          :disabled="!mcdf.available"
          @click="naming = 'new'"
        >
          <font-awesome-icon :icon="['fas', 'plus']" /> New Folder
        </button>
      </template>

      <LoadingSpinner v-if="mcdf.loading && !mcdf.library" block label="Loading the library..." />
      <template v-else-if="mcdf.library">
        <McdfOneDrivePanel />

        <div class="manager-toolbar">
          <SearchInput
            v-model="search"
            placeholder="Search folders, MCDFs, links and comments..."
            aria-label="Search the library"
          />
        </div>

        <div v-if="shown.length" class="stack">
          <FoldSection
            v-for="f in shown"
            :id="`mcdf-folder-${String(f.id)}`"
            :key="f.id"
            class="fold-section--raised"
            :title="f.name"
            :icon="['fad', 'folder']"
            :summary="summaryOf(f)"
            :collapsed="!open.has(f.id)"
            :level="4"
            @toggle="toggle(f.id)"
          >
            <template #actions>
              <template v-if="f.shareLink">
                <a
                  :href="f.shareLink"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn-view btn-sm"
                  :aria-label="`Open Folder ${f.name} in OneDrive`"
                >
                  <font-awesome-icon :icon="['fas', 'arrow-up-right-from-square']" /> Open Folder
                </a>
                <button
                  type="button"
                  class="btn-view btn-sm"
                  :aria-label="`Copy Folder Link of ${f.name}`"
                  @click="mcdf.copyShareLink(f)"
                >
                  <font-awesome-icon :icon="['fas', 'copy']" /> Copy Folder Link
                </button>
              </template>
              <button
                v-else
                type="button"
                class="btn-action btn-sm"
                :aria-label="`Make Folder Link for ${f.name}`"
                :disabled="!mcdf.available"
                @click="mcdf.makeShareLink(f)"
              >
                <font-awesome-icon :icon="['fas', 'link']" /> Make Folder Link
              </button>
              <button
                type="button"
                class="btn-view btn-sm"
                :aria-label="`Links of ${f.name}`"
                @click="linksFor = f.id"
              >
                <font-awesome-icon :icon="['fas', 'link']" /> Links
              </button>
              <button
                type="button"
                class="btn-neutral btn-sm"
                :aria-label="`Rename ${f.name}`"
                :disabled="!mcdf.available"
                @click="naming = f"
              >
                <font-awesome-icon :icon="['fas', 'pen-to-square']" /> Rename
              </button>
              <button
                type="button"
                class="btn-danger btn-sm"
                :aria-label="`Delete ${f.name}`"
                :disabled="!mcdf.available"
                @click="mcdf.deleteFolder(f)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" /> Delete
              </button>
            </template>
            <McdfFolderFiles :folder="f" :search="search" />
          </FoldSection>
        </div>
        <EmptyState v-else-if="mcdf.folders.length" text="No folders or MCDFs match the search." />
        <EmptyState
          v-else
          :icon="['fad', 'folder-open']"
          text="No folders yet."
          hint="Make a folder for a character or a project, then an upload link for whoever has its MCDF."
        />
      </template>
    </ManagerView>

    <McdfFolderDialog
      v-if="naming"
      :folder="naming === 'new' ? undefined : naming"
      @close="naming = null"
      @made="made"
    />
    <McdfLinksDialog v-if="linksFolder" :folder="linksFolder" @close="linksFor = null" />
  </div>
</template>
