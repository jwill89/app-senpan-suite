<script setup lang="ts">
/**
 * Admin Images tab (System section) - central image hosting. The admin picks a
 * category (which maps to a subdirectory of <data>/images) and uploads any
 * number of images at once (drag-and-drop or click to browse), browses the
 * images in that category, and deletes them.
 *
 * Every category is admin-managed (a display name + a directory): all of them
 * can be created, renamed, and deleted. The shared ImagePicker used by the
 * feature editors (announcements, raffles, garapons, ...) browses all of them.
 *
 * Two screens (a lightweight in-tab router via `screen`):
 *   - browse:     category picker + upload drop zone + image grid.
 *   - categories: manage categories (add / rename / delete via a modal).
 */
import { computed, onMounted, ref, watch } from 'vue'
import {
  KitAlert,
  KitButton,
  KitDataTable,
  KitDialog,
  KitFileField,
  KitFormField,
  KitLoadingState,
  KitSelect,
  KitTextField,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import UploadProgress from '@/components/common/ui/UploadProgress.vue'
import { useImagesStore } from '@/stores/images'
import { useUiStore } from '@/stores/ui'
import { assetUrl } from '@/lib/assets'
import { slugify, formatSize } from '@/lib/format'
import type { ImageCategory } from '@/api/client'
import { ACTIONS } from '@/lib/tables'

const images = useImagesStore()
const ui = useUiStore()

type Screen = 'browse' | 'categories'
const screen = ref<Screen>('browse')

/** Directory of the category currently being browsed. */
const selectedDir = ref('')

/** The kinds of image the server takes. */
const KINDS = [
  { type: '.jpg', name: 'JPG' },
  { type: '.jpeg', name: 'JPEG' },
  { type: '.png', name: 'PNG' },
  { type: '.webp', name: 'WebP' },
  { type: '.gif', name: 'GIF' },
  { type: '.svg', name: 'SVG' },
]

const currentImages = computed(() => images.imagesByDir[selectedDir.value] ?? [])

// Upload progress. `uploadProgress` is 0-100 while bytes transfer, then sits at
// 100 while the server saves the files; -1 when idle.
const uploadLabel = computed(() => {
  const p = images.uploadProgress
  if (p < 0) {
    return 'Uploading...'
  }
  if (p < 100) {
    return `Uploading ${p}%`
  }
  return 'Processing...'
})

/** Keep a valid category selected as the list loads/changes. */
watch(
  () => images.sortedCategories,
  (cats) => {
    const first = cats[0]
    if (first && !cats.some((c) => c.dir === selectedDir.value)) {
      selectedDir.value = first.dir
    }
  },
  { immediate: true },
)
// Load the selected category's images whenever the selection changes.
watch(selectedDir, (dir) => {
  if (dir) {
    void images.loadImages(dir)
  }
})

// -- Category management modal ------------------------------------------------
const categoryModal = ref<{ mode: 'create' | 'edit'; dir: string } | null>(null)
const formName = ref('')
const formDir = ref('')
const savingCategory = ref(false)
const categoryProblem = ref('')

// Directory slugs use underscores (spaces + hyphens fold to `_`).
const formDerivedDir = computed(() => slugify(formDir.value || formName.value, '_'))

const categoryColumns: KitColumn<ImageCategory>[] = [
  { key: 'name', label: 'Category', sortable: true, rowHeader: true },
  { key: 'dir', label: 'Directory', sortable: true },
  { key: 'fileCount', label: 'Images', sortable: true, align: 'end' },
  {
    key: 'totalSize',
    label: 'Size',
    sortable: true,
    align: 'end',
    text: (c) => formatSize(c.totalSize),
    sortValue: (c) => c.totalSize,
  },
  ACTIONS,
]

function openNewCategory(): void {
  formName.value = ''
  formDir.value = ''
  categoryModal.value = { mode: 'create', dir: '' }
}
function startEditCategory(c: ImageCategory): void {
  formName.value = c.name
  formDir.value = c.dir
  categoryModal.value = { mode: 'edit', dir: c.dir }
}
function closeModal(): void {
  categoryModal.value = null
  categoryProblem.value = ''
}

async function submitCategory(): Promise<void> {
  if (!categoryModal.value) {
    return
  }
  categoryProblem.value = formName.value.trim() ? '' : 'Give the category a name.'
  if (categoryProblem.value) {
    return
  }
  savingCategory.value = true
  try {
    const dir =
      categoryModal.value.mode === 'edit'
        ? await images.saveCategory(
            'rename',
            formName.value,
            categoryModal.value.dir,
            formDir.value,
          )
        : await images.saveCategory('create', formName.value, formDir.value)
    if (dir) {
      selectedDir.value = dir
      closeModal()
    }
  } finally {
    savingCategory.value = false
  }
}

// -- Upload + delete (browse screen) ------------------------------------------
function upload(files: File[]): void {
  if (selectedDir.value) {
    void images.uploadImages(selectedDir.value, files)
  }
}

/** Copies an image's absolute public URL to the clipboard. */
async function copyUrl(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url)
    ui.notify('URL copied to clipboard', 'success')
  } catch {
    ui.notify(url, 'info')
  }
}

onMounted(() => images.loadCategories())
</script>

<template>
  <div class="tab-body">
    <!-- -- Manage categories --------------------------------------------------- -->
    <AdminPanel v-if="screen === 'categories'">
      <SubPageHeader
        title="Image Categories"
        :icon="['fad', 'folder-open']"
        @back="screen = 'browse'"
      />
      <p class="text-muted text-xs mb-12">
        Each category maps to a subdirectory of <span class="code-highlight">images/</span>.
        Deleting a category removes its folder and all images in it - anything still referencing
        those images (announcements, raffles, ...) will lose them.
      </p>
      <div class="flex-toolbar flex-end mb-16">
        <KitButton variant="success" size="small" @click="openNewCategory">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Category
        </KitButton>
      </div>

      <KitDataTable
        :rows="images.sortedCategories"
        :columns="categoryColumns"
        row-key="dir"
        label="Image categories"
        stack-below="44rem"
        :loading="images.loading"
        empty-title="No categories yet"
      >
        <template #cell-name="{ row }">
          <font-awesome-icon :icon="['fad', 'folder']" /> {{ row.name }}
        </template>
        <template #cell-dir="{ row }">
          <span class="code-highlight">images/{{ row.dir }}</span>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitButton
              variant="success"
              size="small"
              title="Rename this category"
              @click="startEditCategory(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'pen-to-square']" /></template> Edit
            </KitButton>
            <KitButton
              variant="danger"
              size="small"
              title="Delete this category"
              @click="images.deleteCategory(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template> Delete
            </KitButton>
          </div>
        </template>
      </KitDataTable>
    </AdminPanel>

    <!-- -- Browse: category picker + upload + image grid ----------------------- -->
    <ManagerView v-else title="Images" :icon="['fad', 'images']">
      <template #actions>
        <KitButton size="small" @click="screen = 'categories'">
          <template #icon><font-awesome-icon :icon="['fad', 'folder-open']" /></template> Manage
          Categories
        </KitButton>
      </template>

      <p class="text-muted text-xs mb-12">
        Pick a category, then drag &amp; drop images (or click to browse) to upload them. Allowed
        types: .jpg, .jpeg, .png, .webp, .gif, .svg. Uploading a file with an existing name replaces
        it.
      </p>

      <KitLoadingState
        v-if="images.loading && images.categories.length === 0"
        label="Loading categories..."
      />

      <template v-else>
        <div class="flex-toolbar mb-12">
          <KitFormField
            id="image-category"
            v-slot="field"
            label="Category"
            class="field--flush min-w-240"
          >
            <KitSelect
              v-bind="field"
              v-model="selectedDir"
              :options="images.sortedCategories.map((c) => ({ value: c.dir, label: c.name }))"
            />
          </KitFormField>
        </div>

        <KitFormField
          v-slot="field"
          class="mb-16"
          group
          :label="`Upload to images/${selectedDir}/`"
        >
          <KitFileField
            v-bind="field"
            multiple
            drop
            :accept="KINDS"
            :busy="images.uploading"
            :disabled="!selectedDir"
            @add="upload"
          >
            <template #choose-icon
              ><font-awesome-icon :icon="['fad', 'cloud-arrow-up']"
            /></template>
          </KitFileField>
        </KitFormField>

        <!-- Live upload progress (large uploads can take a while over a slow link). -->
        <UploadProgress
          v-if="images.uploading"
          class="mb-16"
          :percent="images.uploadProgress"
          :label="uploadLabel"
          :processing="images.uploadProgress >= 100"
        />

        <KitLoadingState
          v-if="images.loadingImages && currentImages.length === 0"
          label="Loading images..."
        />

        <div v-else-if="currentImages.length" class="file-grid">
          <figure v-for="img in currentImages" :key="img.name" class="file-card">
            <div class="media-tile-wrap">
              <a :href="assetUrl(img.url)" target="_blank" rel="noopener" class="media-tile">
                <img :src="assetUrl(img.path)" :alt="img.name" loading="lazy" />
              </a>
              <button
                type="button"
                class="file-del-overlay"
                title="Delete this image"
                :aria-label="`Delete ${img.name}`"
                @click="images.deleteImage(selectedDir, img.name)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </button>
            </div>
            <figcaption class="file-card-body">
              <span class="file-name code-highlight" :title="img.name">{{ img.name }}</span>
              <span class="text-muted text-xs">{{ formatSize(img.size) }}</span>
              <KitButton
                size="small"
                class="file-copy-btn"
                title="Copy public URL to clipboard"
                @click="copyUrl(img.url)"
              >
                <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy URL
              </KitButton>
            </figcaption>
          </figure>
        </div>

        <p v-else-if="!images.loadingImages" class="text-muted py-16">
          No images in this category yet. Drop some above to get started.
        </p>
      </template>
    </ManagerView>

    <!-- -- Create / rename category modal -------------------------------------- -->
    <KitDialog
      v-if="categoryModal"
      open
      width="narrow"
      :title="categoryModal.mode === 'edit' ? 'Rename Category' : 'New Category'"
      :submit-label="categoryModal.mode === 'edit' ? 'Save' : 'Create'"
      :busy="savingCategory"
      @submit="submitCategory"
      @update:open="closeModal"
    >
      <KitFormField v-slot="field" label="Category Name" required :error="categoryProblem">
        <KitTextField v-bind="field" v-model="formName" placeholder="Event Banners" />
      </KitFormField>
      <KitFormField
        v-slot="field"
        label="Directory Name"
        :hint="formDerivedDir ? `Directory: images/${formDerivedDir}/` : undefined"
      >
        <KitTextField v-bind="field" v-model="formDir" placeholder="Made from the name" />
      </KitFormField>
      <KitAlert v-if="categoryModal.mode === 'edit'" tone="warning">
        Renaming the directory moves the folder on disk and changes the public URL of every image in
        it: existing references to the old path will break.
      </KitAlert>
    </KitDialog>
  </div>
</template>
