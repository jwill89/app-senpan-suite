<script setup lang="ts">
/**
 * Admin Carrd Upload tab (Atelier Yao section) - image hosting for external Carrd
 * sites. The admin creates "projects" (folders under <data>/carrd, served at
 * carrd.senpan.cafe/<folder>/...), then uploads images into the project root or
 * into arbitrarily nested sub-directories.
 *
 * Two screens, following the standard manager model:
 *   - list:   a "+ New Project" create form plus a table of projects (title,
 *             folder, sub-folder count, file count, total size) with edit
 *             (rename title + folder) and delete row actions. Clicking a project
 *             opens it.
 *   - detail: the open project (breadcrumb, sub-folders, upload drop zone, media
 *             grid) on its own page with a Back button.
 *
 * Uploading an image whose name already exists overwrites it server-side, so a
 * Carrd site referencing that URL picks up the replacement.
 */
import { computed, onMounted, ref } from 'vue'
import {
  KitAlert,
  KitButton,
  KitDataTable,
  KitDialog,
  KitFileField,
  KitFormField,
  KitIconButton,
  KitLoadingState,
  KitTextField,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import {
  useCarrdStore,
  carrdImageUrl,
  carrdPreviewUrl,
  joinCarrdPath,
  CARRD_BASE_URL,
} from '@/stores/carrd'
import { useUiStore } from '@/stores/ui'
import { slugify, formatSize } from '@/lib/format'
import type { CarrdProject } from '@/api/client'
import { ACTIONS } from '@/lib/tables'

const carrd = useCarrdStore()
const ui = useUiStore()

type Screen = 'list' | 'detail'
const screen = ref<Screen>('list')

/**
 * Create/rename modal state. `null` = closed; otherwise the mode and (for
 * "edit") the folder of the project being renamed. `formTitle`/`formFolder`
 * back the inputs for both modes.
 */
const projectModal = ref<{ mode: 'create' | 'edit'; folder: string } | null>(null)
const formTitle = ref('')
const formFolder = ref('')
const savingProject = ref(false)
const projectProblem = ref('')

/** New sub-directory inline-form state. */
const addingDir = ref(false)
const newDirName = ref('')

/** The kinds of file a project holds. */
const KINDS = [
  { type: '.jpg', name: 'JPG' },
  { type: '.jpeg', name: 'JPEG' },
  { type: '.png', name: 'PNG' },
  { type: '.webp', name: 'WebP' },
  { type: '.gif', name: 'GIF' },
  { type: '.mp3', name: 'MP3' },
  { type: '.mp4', name: 'MP4' },
]

/** The currently selected project record (for header display), or null. */
const selectedProject = computed(
  () => carrd.projects.find((p) => p.folder === carrd.selectedFolder) ?? null,
)

const projectColumns: KitColumn<CarrdProject>[] = [
  { key: 'title', label: 'Project', sortable: true, rowHeader: true },
  { key: 'folder', label: 'Folder', sortable: true },
  { key: 'subfolderCount', label: 'Sub-folders', sortable: true, searchable: false, align: 'end' },
  { key: 'fileCount', label: 'Files', sortable: true, searchable: false, align: 'end' },
  {
    key: 'totalSize',
    label: 'Size',
    sortable: true,
    searchable: false,
    align: 'end',
    text: (project) => formatSize(project.totalSize),
    sortValue: (project) => project.totalSize,
  },
  ACTIONS,
]

/**
 * Breadcrumb trail for the current path within the open project: the project
 * root followed by one crumb per path segment, each carrying the path to
 * navigate to when clicked.
 */
const breadcrumbs = computed(() => {
  const project = selectedProject.value
  if (!project) {
    return []
  }
  const crumbs = [{ label: project.title, path: '' }]
  let acc = ''
  for (const seg of carrd.currentPath.split('/').filter(Boolean)) {
    acc = joinCarrdPath(acc, seg)
    crumbs.push({ label: seg, path: acc })
  }
  return crumbs
})

/** Live preview of the folder slug the modal's inputs would produce. */
const formDerivedFolder = computed(() => slugify(formFolder.value || formTitle.value))

// -- Navigation -----------------------------------------------------------------
async function openProject(p: CarrdProject): Promise<void> {
  await carrd.openProject(p.folder)
  screen.value = 'detail'
}

function backToList(): void {
  screen.value = 'list'
  void carrd.loadProjects() // refresh counts/size after edits in the project
}

// -- Create / rename modal ------------------------------------------------------
function openNew(): void {
  formTitle.value = ''
  projectProblem.value = ''
  formFolder.value = ''
  projectModal.value = { mode: 'create', folder: '' }
}

function startEdit(p: CarrdProject): void {
  formTitle.value = p.title
  projectProblem.value = ''
  formFolder.value = p.folder
  projectModal.value = { mode: 'edit', folder: p.folder }
}

function closeModal(): void {
  projectModal.value = null
}

async function submitProject(): Promise<void> {
  if (!projectModal.value) {
    return
  }
  projectProblem.value = formTitle.value.trim() ? '' : 'Give the project a title.'
  if (projectProblem.value) {
    return
  }
  savingProject.value = true
  try {
    if (projectModal.value.mode === 'edit') {
      const ok = await carrd.renameProject(
        projectModal.value.folder,
        formTitle.value,
        formFolder.value,
      )
      if (ok) {
        closeModal()
      }
    } else {
      // The store creates and opens the project (loads its contents) on success.
      const folder = await carrd.createProject(formTitle.value, formFolder.value)
      if (folder) {
        closeModal()
        screen.value = 'detail'
      }
    }
  } finally {
    savingProject.value = false
  }
}

// -- Upload + sub-folders (detail screen) ---------------------------------------
/** Submits the inline new-sub-directory form. */
async function submitDir(): Promise<void> {
  if (!newDirName.value.trim()) {
    return
  }
  const ok = await carrd.createDir(newDirName.value)
  if (ok) {
    newDirName.value = ''
    addingDir.value = false
  }
}

function cancelAddDir(): void {
  addingDir.value = false
  newDirName.value = ''
}

/** Copies an image's public URL (including the current path) to the clipboard. */
async function copyUrl(name: string): Promise<void> {
  const folder = carrd.selectedFolder
  if (!folder) {
    return
  }
  const url = carrdImageUrl(folder, carrd.currentPath, name)
  try {
    await navigator.clipboard.writeText(url)
    ui.notify('URL copied to clipboard', 'success')
  } catch {
    ui.notify(url, 'info')
  }
}

/** Classifies a file by extension so the grid renders the right media element. */
function fileKind(name: string): 'image' | 'audio' | 'video' {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (ext === 'mp3') {
    return 'audio'
  }
  if (ext === 'mp4') {
    return 'video'
  }
  return 'image'
}

/** This site's address for a file at the current path, which the grid shows. */
function fileUrl(name: string): string {
  return carrdPreviewUrl(carrd.selectedFolder ?? '', carrd.currentPath, name)
}

/** The Carrd host's public URL for a file at the current path, which a thumbnail opens. */
function publicUrl(name: string): string {
  return carrdImageUrl(carrd.selectedFolder ?? '', carrd.currentPath, name)
}

onMounted(() => carrd.loadProjects())
</script>

<template>
  <div class="tab-body">
    <!-- -- Detail: open project (breadcrumb + folders + upload + media grid) ---- -->
    <AdminPanel v-if="screen === 'detail' && selectedProject">
      <SubPageHeader @back="backToList">
        <font-awesome-icon :icon="['fad', 'folder-open']" /> {{ selectedProject.title }}
      </SubPageHeader>

      <p class="text-muted text-xs mb-12">
        Served from
        <span class="code-highlight">{{ CARRD_BASE_URL }}/{{ selectedProject.folder }}/...</span>.
        Uploading a file with an existing name replaces it.
      </p>

      <div class="flex-toolbar mb-12">
        <!-- Breadcrumb: project root -> nested path -->
        <nav class="carrd-breadcrumb" aria-label="Folder path">
          <template v-for="(crumb, i) in breadcrumbs" :key="crumb.path">
            <span v-if="i > 0" class="carrd-crumb-sep">/</span>
            <button
              type="button"
              class="carrd-crumb"
              :class="{ 'is-current': i === breadcrumbs.length - 1 }"
              :disabled="i === breadcrumbs.length - 1"
              @click="carrd.navigate(crumb.path)"
            >
              <font-awesome-icon v-if="i === 0" :icon="['fad', 'folder-open']" /> {{ crumb.label }}
            </button>
          </template>
        </nav>
      </div>

      <!-- Sub-folders at the current path + create-folder control -->
      <div class="carrd-dirs mb-12">
        <span v-for="dir in carrd.dirs" :key="dir" class="carrd-dir">
          <KitButton size="small" @click="carrd.navigate(joinCarrdPath(carrd.currentPath, dir))">
            <template #icon><font-awesome-icon :icon="['fad', 'folder']" /></template>
            {{ dir }}
          </KitButton>
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Delete the folder ${dir}`"
            title="Delete this folder"
            @click="carrd.deleteDir(dir)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </span>

        <template v-if="addingDir">
          <KitTextField
            v-model="newDirName"
            class="carrd-dir-input"
            placeholder="folder name"
            aria-label="New folder name"
            @keyup.enter="submitDir"
            @keyup.esc="cancelAddDir"
          />
          <KitButton variant="success" size="small" @click="submitDir">Add</KitButton>
          <KitButton size="small" @click="cancelAddDir">Cancel</KitButton>
        </template>
        <KitButton v-else variant="success" size="small" @click="addingDir = true">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Folder
        </KitButton>
      </div>

      <KitFormField v-slot="field" class="mb-16" group label="Upload to this folder">
        <KitFileField
          v-bind="field"
          multiple
          drop
          :accept="KINDS"
          :busy="carrd.uploading"
          @add="carrd.uploadImages"
        >
          <template #choose-icon><font-awesome-icon :icon="['fad', 'cloud-arrow-up']" /></template>
        </KitFileField>
      </KitFormField>

      <KitLoadingState
        v-if="carrd.loadingImages && carrd.images.length === 0"
        label="Loading images..."
      />

      <div v-else-if="carrd.images.length" class="file-grid">
        <figure v-for="img in carrd.images" :key="img.name" class="file-card">
          <div class="media-tile-wrap">
            <!-- Image: clickable thumbnail -->
            <a
              v-if="fileKind(img.name) === 'image'"
              :href="publicUrl(img.name)"
              target="_blank"
              rel="noopener"
              class="media-tile"
            >
              <img :src="fileUrl(img.name)" :alt="img.name" loading="lazy" />
            </a>
            <!-- Video: inline player -->
            <!-- eslint-disable-next-line vuejs-accessibility/media-has-caption -- an admin preview of an uploaded file; the app holds no caption track to offer for it -->
            <video
              v-else-if="fileKind(img.name) === 'video'"
              :src="fileUrl(img.name)"
              class="media-tile carrd-media"
              controls
              preload="metadata"
            ></video>
            <!-- Audio: icon placeholder (player lives in the card body) -->
            <div v-else class="media-tile carrd-file-icon">
              <font-awesome-icon :icon="['fad', 'file-audio']" />
            </div>
            <button
              type="button"
              class="file-del-overlay"
              title="Delete this file"
              :aria-label="`Delete ${img.name}`"
              @click="carrd.deleteImage(img.name)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </button>
          </div>
          <figcaption class="file-card-body">
            <span class="file-name code-highlight" :title="img.name">{{ img.name }}</span>
            <span class="text-muted text-xs">{{ formatSize(img.size) }}</span>
            <!-- eslint-disable-next-line vuejs-accessibility/media-has-caption -- an admin preview of an uploaded file; the app holds no caption track to offer for it -->
            <audio
              v-if="fileKind(img.name) === 'audio'"
              :src="fileUrl(img.name)"
              class="carrd-audio"
              controls
              preload="none"
            ></audio>
            <KitButton
              size="small"
              class="file-copy-btn"
              title="Copy public URL to clipboard"
              @click="copyUrl(img.name)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy URL
            </KitButton>
          </figcaption>
        </figure>
      </div>

      <p v-else-if="!carrd.loadingImages" class="text-muted py-16">
        No images in this folder yet. Drop some above, or create a sub-folder to organize them.
      </p>
    </AdminPanel>

    <!-- -- List: projects table (create/rename via modal) ----------------------- -->
    <ManagerView v-else title="Carrd Upload" :icon="['fad', 'images']">
      <template #actions>
        <KitButton variant="success" size="small" @click="openNew">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Project
        </KitButton>
      </template>

      <p class="text-muted text-xs mb-12">
        Images are served from
        <span class="code-highlight">{{ CARRD_BASE_URL }}/&lt;folder&gt;/...</span>
        for embedding in external Carrd sites. A project can hold files directly or in nested
        sub-folders. Open a project to upload and organize its files.
      </p>

      <KitDataTable
        :rows="carrd.projects"
        :columns="projectColumns"
        row-key="folder"
        label="Projects"
        :searchable="carrd.projects.length > 0"
        search-label="Search projects"
        stack-below="46rem"
        :loading="carrd.loading"
        loading-label="Loading projects..."
        empty-title="No projects yet"
        empty-message="Press New Project to start uploading images."
        no-match-title="No projects match the search"
      >
        <template #cell-title="{ row }">
          <button type="button" class="record-open" @click="openProject(row)">
            <font-awesome-icon :icon="['fad', 'folder']" /> {{ row.title }}
          </button>
        </template>
        <template #cell-folder="{ row }">
          <span class="code-highlight">/{{ row.folder }}</span>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitButton
              variant="success"
              size="small"
              title="Rename this project"
              @click="startEdit(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'pen-to-square']" /></template>
              Edit
            </KitButton>
            <KitButton
              variant="danger"
              size="small"
              title="Delete this project"
              @click="carrd.deleteProject(row.folder, row.title)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template> Delete
            </KitButton>
          </div>
        </template>
      </KitDataTable>
    </ManagerView>

    <!-- -- Create / rename project modal --------------------------------------- -->
    <KitDialog
      v-if="projectModal"
      open
      width="narrow"
      :title="projectModal.mode === 'edit' ? 'Rename Project' : 'New Project'"
      :submit-label="projectModal.mode === 'edit' ? 'Save' : 'Create'"
      :busy="savingProject"
      @submit="submitProject"
      @update:open="closeModal"
    >
      <KitFormField v-slot="field" label="Project Title" required :error="projectProblem">
        <KitTextField v-bind="field" v-model="formTitle" placeholder="My Carrd Project" />
      </KitFormField>
      <KitFormField
        v-slot="field"
        label="Folder Name"
        :hint="
          formDerivedFolder ? `URL folder: ${CARRD_BASE_URL}/${formDerivedFolder}/` : undefined
        "
      >
        <KitTextField
          v-bind="field"
          v-model="formFolder"
          :placeholder="projectModal.mode === 'create' ? 'Made from the title' : 'folder name'"
        />
      </KitFormField>
      <KitAlert v-if="projectModal.mode === 'edit'" tone="warning">
        Renaming the folder changes the public URL of every file in this project: existing Carrd
        embeds pointing at the old folder will break.
      </KitAlert>
    </KitDialog>
  </div>
</template>

<style scoped>
/* Breadcrumb path. */
.carrd-breadcrumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  min-width: 0;
}

.carrd-crumb {
  background: none;
  border: 0;
  padding: 2px 4px;
  margin: 0;
  font: inherit;
  color: var(--text-muted);
  cursor: pointer;
  border-radius: 0;
}

.carrd-crumb:hover:not(:disabled) {
  color: var(--highlight);
}

.carrd-crumb.is-current {
  color: var(--highlight);
  font-weight: 600;
  cursor: default;
}

.carrd-crumb-sep {
  color: var(--text-muted);
  opacity: 0.6;
}

/* Sub-folder chips + create control. */
.carrd-dirs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

/* A folder: what opens it, and what deletes it, as one. */
.carrd-dir {
  display: inline-flex;
}

.carrd-dir-input {
  width: 160px;
}

/* Video preview fills the square thumb like an image. */
.carrd-media {
  width: 100%;
  object-fit: contain;
}

/* Audio (and other non-previewable) files show a centered file-type glyph. */
.carrd-file-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 2.6rem;
}

/* Inline audio player in the card body. */
.carrd-audio {
  width: 100%;
  height: 32px;
  margin-top: 2px;
}
</style>
