<script setup lang="ts">
/**
 * Admin reading-list item create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): the title's AniList page to fill it in from, what it is, the curator's
 * comments, and where to read it.
 *
 * Hosted by the Book Club tab: it emits `saved` on a successful save and `cancel` to go back.
 */
import { computed, useId } from 'vue'
import {
  KitButton,
  KitFileField,
  KitFormField,
  KitIconButton,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import DiscordPostPreview from './DiscordPostPreview.vue'
import { assetUrl } from '@/lib/assets'
import { bookItemPost } from '@/lib/discordPosts'
import { useBookclubStore, type ReadingListSourceForm } from '@/stores/bookclub'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const bookclub = useBookclubStore()

/** The pictures the server takes as a cover. */
const KINDS = [
  { type: '.jpg', name: 'JPG' },
  { type: '.jpeg', name: 'JPEG' },
  { type: '.png', name: 'PNG' },
  { type: '.webp', name: 'WebP' },
  { type: '.gif', name: 'GIF' },
]

const form = computed(() => bookclub.itemForm)
const sourcesProblem = useId()

/** Whether a source has a title and no link, which saving would drop. */
function linkMissing(source: ReadingListSourceForm): boolean {
  return !!source.title.trim() && !source.url.trim()
}

const problems = computed(() => ({
  title: form.value.title.trim() ? '' : 'Give the item its title.',
  sources: form.value.sources.some(linkMissing) ? 'Give each one its link, or remove it.' : '',
}))

/** Sends the picked picture, which becomes the item's cover once the server has it. */
function onCover(files: File[]): void {
  const [file] = files
  if (file) {
    void bookclub.uploadCover(file)
  }
}

/** What publishing its list would post of it. */
const post = computed(() => bookItemPost(form.value, bookclub.commentsLabel))

async function save(): Promise<void> {
  if (await bookclub.saveItem()) {
    emit('saved')
  }
}
</script>

<template>
  <RecordForm
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Item' : 'New Item'"
    :icon="['fad', 'book']"
    :form="form"
    save-label="Save Item"
    :saving="bookclub.savingItem"
    :problems="problems"
    @save="save"
    @cancel="emit('cancel')"
  >
    <FormSection title="From AniList">
      <KitFormField
        v-slot="field"
        label="Find a Title"
        hint="Picking a result fills in the form; the tropes and the comments stay yours."
      >
        <div class="copy-line">
          <KitTextField
            v-bind="field"
            v-model="bookclub.lookupQuery"
            type="search"
            autocomplete="off"
            @keydown.enter="bookclub.runLookup()"
          />
          <KitButton :loading="bookclub.looking" @click="bookclub.runLookup()">
            <template #icon><font-awesome-icon :icon="['fas', 'magnifying-glass']" /></template>
            Search
          </KitButton>
        </div>
      </KitFormField>
      <ul v-if="bookclub.lookupResults.length" class="book-club-results">
        <li v-for="(result, i) in bookclub.lookupResults" :key="i">
          <button
            type="button"
            class="book-club-result"
            @click="bookclub.applyLookupResult(result)"
          >
            <img
              v-if="result.coverImage"
              :src="result.coverImage"
              class="media-cover media-cover--book-sm"
              alt=""
            />
            <span class="book-club-result-info">
              <strong>{{ result.title }}</strong>
              <small class="text-muted">
                {{
                  [result.format, result.chapters && `${result.chapters} chapters`]
                    .filter(Boolean)
                    .join(', ')
                }}
              </small>
            </span>
          </button>
        </li>
      </ul>
    </FormSection>

    <FormSection title="Basics">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Title" required :error="shown.title">
            <KitTextField v-bind="field" v-model="form.title" autocomplete="off" />
          </KitFormField>
          <div class="form-line form-line--two">
            <KitFormField v-slot="field" label="Format">
              <KitTextField
                v-bind="field"
                v-model="form.format"
                placeholder="Manga, Manhwa, Danmei..."
                autocomplete="off"
              />
            </KitFormField>
            <KitFormField v-slot="field" label="Chapters">
              <KitTextField
                v-bind="field"
                v-model="form.chapters"
                placeholder="156"
                autocomplete="off"
              />
            </KitFormField>
            <KitFormField v-slot="field" label="Genres" hint="With commas between them.">
              <KitTextField
                v-bind="field"
                v-model="form.genres"
                placeholder="Romance, Fantasy"
                autocomplete="off"
              />
            </KitFormField>
            <KitFormField v-slot="field" label="Tropes" hint="With commas between them.">
              <KitTextField
                v-bind="field"
                v-model="form.tropes"
                placeholder="Enemies to Lovers, Slow Burn"
                autocomplete="off"
              />
            </KitFormField>
          </div>
          <KitFormField v-slot="field" label="Description" group>
            <MarkdownEditor
              v-bind="field"
              v-model="form.summary"
              dialect="discord"
              placeholder="What it is about"
            />
          </KitFormField>
        </div>
        <div class="form-stack">
          <KitFormField v-slot="field" label="Cover" group>
            <div class="book-club-cover">
              <img
                v-if="form.coverImage"
                :src="assetUrl(form.coverImage)"
                class="media-cover media-cover--book-lg"
                alt="The cover picked"
              />
              <div v-else class="media-cover media-cover--book-lg media-empty">
                <font-awesome-icon :icon="['fad', 'image']" />
              </div>
              <div class="book-club-cover-actions">
                <KitFileField
                  v-bind="field"
                  :accept="KINDS"
                  :busy="bookclub.coverUploading"
                  choose-label="Upload"
                  @add="onCover"
                >
                  <template #choose-icon><font-awesome-icon :icon="['fas', 'upload']" /></template>
                </KitFileField>
                <KitButton
                  v-if="form.coverImage"
                  variant="danger"
                  size="small"
                  @click="form.coverImage = ''"
                >
                  <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
                  Remove
                </KitButton>
              </div>
            </div>
          </KitFormField>
          <KitFormField v-slot="field" label="Cover Address" hint="Or the address of one online.">
            <KitTextField
              v-bind="field"
              v-model="form.coverImage"
              placeholder="https://..."
              autocomplete="off"
            />
          </KitFormField>
        </div>
      </div>
    </FormSection>

    <FormSection title="Comments">
      <KitFormField v-slot="field" :label="bookclub.commentsLabel" group>
        <MarkdownEditor
          v-bind="field"
          v-model="form.comments"
          dialect="discord"
          placeholder="Why it is on the list"
        />
      </KitFormField>
    </FormSection>

    <FormSection title="Sources" description="Where to read it, linked from its Discord post.">
      <div class="record-rows">
        <div
          v-for="(source, i) in form.sources"
          :key="source._uid"
          class="record-row record-row--source"
          role="group"
          :aria-label="source.title.trim() || `Source ${i + 1}`"
        >
          <KitFormField v-slot="field" label="Title">
            <KitTextField v-bind="field" v-model="source.title" autocomplete="off" />
          </KitFormField>
          <KitFormField v-slot="field" label="Link">
            <KitTextField
              v-bind="field"
              v-model="source.url"
              :invalid="!!shown.sources && linkMissing(source)"
              :described-by="shown.sources ? sourcesProblem : undefined"
              type="url"
              placeholder="https://..."
              autocomplete="off"
            />
          </KitFormField>
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Remove ${source.title.trim() || `source ${i + 1}`}`"
            @click="bookclub.removeSourceRow(i)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </div>
        <p v-if="shown.sources" :id="sourcesProblem" class="record-rows-problem">
          {{ shown.sources }}
        </p>
        <div>
          <KitButton variant="success" size="small" @click="bookclub.addSourceRow()">
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
            Add Source
          </KitButton>
        </div>
      </div>
    </FormSection>

    <DiscordPostPreview :post="post" />
  </RecordForm>
</template>

<style scoped>
.book-club-results {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 280px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.book-club-result {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius);
  background: var(--input-bg);
  color: var(--text);
  text-align: start;
}

.book-club-result:hover {
  border-color: var(--accent);
}

.book-club-result-info {
  display: flex;
  flex-direction: column;
}

.book-club-cover {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
}

.book-club-cover-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
</style>
