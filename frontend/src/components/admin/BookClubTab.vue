<script setup lang="ts">
/**
 * Admin Book Club tab - manage reading lists and their items, then publish a
 * list to Discord. Master/detail in one tab: the list of reading lists, and the
 * selected list's items, each made and edited on a screen of its own
 * (BookClubItemForm).
 *
 * Generic across all book clubs: the active club (set by the router via
 * `bookclub.openClub`) supplies the club name, icon, and the curator-comments
 * field label (e.g. "Yao's Comments" for Yaoi, "Drani's Comments" for Yuri).
 *
 * "Publish" posts every item in the list as its own Discord embed via the club's
 * configured webhook.
 */
import { ref, watch } from 'vue'
import {
  KitButton,
  KitEmptyState,
  KitIconButton,
  KitLoadingState,
  KitTextField,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import ListRow from '@/components/common/ui/ListRow.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import BookClubItemForm from './BookClubItemForm.vue'
import WebhookForm from './WebhookForm.vue'
import { useBookclubStore } from '@/stores/bookclub'
import { assetUrl } from '@/lib/assets'
import type { ReadingListItem, ReadingListSummary } from '@/api/client'

const bookclub = useBookclubStore()

// Inline rename state for a reading list (themed, avoids native prompt()).
const editingListId = ref<number | null>(null)
const editingTitle = ref('')

// The reading lists (or the open one's items), the club's webhook, or an item's form.
const screen = ref<'list' | 'webhook' | 'item'>('list')

// Another club's tab starts on its overview.
watch(
  () => bookclub.activeClubSlug,
  () => {
    screen.value = 'list'
  },
)

function openWebhook(): void {
  screen.value = 'webhook'
}
async function submitWebhook(url: string): Promise<void> {
  if (await bookclub.saveWebhook(url)) {
    screen.value = 'list'
  }
}

function openNewItem(): void {
  bookclub.newItem()
  screen.value = 'item'
}
function openEditItem(item: ReadingListItem): void {
  bookclub.editItem(item)
  screen.value = 'item'
}

/** What an item is, and how long: "Manhwa, 156 chapters". */
function itemKind(item: ReadingListItem): string {
  return [item.format, item.chapters && `${item.chapters} chapters`].filter(Boolean).join(', ')
}

function startRename(list: ReadingListSummary): void {
  editingListId.value = list.id
  editingTitle.value = list.title
}
async function commitRename(list: ReadingListSummary): Promise<void> {
  await bookclub.renameList(list, editingTitle.value)
  editingListId.value = null
}
function cancelRename(): void {
  editingListId.value = null
}
</script>

<template>
  <div class="tab-body">
    <WebhookForm
      v-if="screen === 'webhook'"
      :system="bookclub.clubName"
      note="Publishing a reading list posts each of its items to this channel."
      :url="bookclub.webhookUrl"
      :saving="bookclub.savingWebhook"
      @save="submitWebhook"
      @cancel="screen = 'list'"
    />

    <BookClubItemForm
      v-else-if="bookclub.selectedList && screen === 'item'"
      @saved="screen = 'list'"
      @cancel="screen = 'list'"
    />

    <!-- One reading list's items -->
    <AdminPanel v-else-if="bookclub.selectedList">
      <SubPageHeader
        :icon="['fad', bookclub.clubIcon]"
        :title="bookclub.selectedList.title"
        @back="bookclub.closeList()"
      />
      <div class="flex-toolbar flex-end mb-16">
        <KitButton
          variant="primary"
          size="small"
          :loading="bookclub.publishing"
          :disabled="bookclub.publishing || !bookclub.selectedList.items?.length"
          @click="bookclub.publishList(bookclub.selectedList)"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'paper-plane']" /></template> Publish to
          Discord
        </KitButton>
        <KitButton variant="success" size="small" @click="openNewItem">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Item
        </KitButton>
      </div>

      <KitLoadingState v-if="bookclub.detailLoading" label="Loading items..." />

      <!-- Items -->
      <template v-else>
        <div v-if="bookclub.selectedList.items?.length" class="list-rows">
          <ListRow v-for="item in bookclub.selectedList.items" :key="item.id">
            <template #media>
              <img
                v-if="item.coverImage"
                :src="assetUrl(item.coverImage)"
                class="media-cover media-cover--book"
                alt="Cover"
              />
              <div v-else class="media-cover media-cover--book media-empty">
                <font-awesome-icon :icon="['fad', 'image']" />
              </div>
            </template>
            <h3 class="list-row__title">{{ item.title }}</h3>
            <p v-if="itemKind(item)" class="text-muted text-sm list-row__meta">
              {{ itemKind(item) }}
            </p>
            <p v-if="item.genres" class="text-muted text-sm">{{ item.genres }}</p>
            <p v-if="item.tropes" class="text-muted text-sm">Tropes: {{ item.tropes }}</p>
            <p v-if="item.sources.length" class="text-sm book-club-item-sources">
              <a
                v-for="(src, i) in item.sources"
                :key="i"
                :href="src.url"
                target="_blank"
                rel="noopener"
                class="book-club-source-link"
              >
                <font-awesome-icon :icon="['fad', 'link']" /> {{ src.title || 'Source' }}
              </a>
            </p>
            <template #actions>
              <!-- Icon-only buttons in a repeating list: FontAwesome renders the
                   glyph aria-hidden, so without a label these announce as just
                   "button". Naming them per ITEM also distinguishes one row's
                   Edit from the next when tabbing or listing controls. -->
              <KitIconButton
                variant="success"
                size="small"
                :label="`Edit ${item.title}`"
                :title="`Edit ${item.title}`"
                @click="openEditItem(item)"
              >
                <font-awesome-icon :icon="['fas', 'pen-to-square']" />
              </KitIconButton>
              <KitIconButton
                variant="danger"
                size="small"
                :label="`Delete ${item.title}`"
                :title="`Delete ${item.title}`"
                @click="bookclub.deleteItem(item)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </KitIconButton>
            </template>
          </ListRow>
        </div>
        <KitEmptyState v-else title="No items yet. Add one with “New Item”." />
      </template>
    </AdminPanel>

    <!-- Reading lists overview -->
    <ManagerView v-else :title="`${bookclub.clubName} - Reading Lists`" :icon="['fad', 'book']">
      <template #actions>
        <KitButton size="small" @click="openWebhook">
          <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template> Webhook
        </KitButton>
      </template>

      <template #toolbar>
        <KitTextField
          v-model="bookclub.newListTitle"
          placeholder="New reading list title..."
          aria-label="New reading list title"
          class="flex-1 min-w-240 max-w-360"
          @keyup.enter="bookclub.createList()"
        />
        <KitButton
          variant="success"
          size="small"
          :loading="bookclub.creatingList"
          :disabled="bookclub.creatingList || !bookclub.newListTitle.trim()"
          @click="bookclub.createList()"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> Create List
        </KitButton>
      </template>

      <div v-if="!bookclub.webhookUrl && bookclub.lists.length" class="text-muted text-xs mb-12">
        <font-awesome-icon :icon="['fad', 'triangle-exclamation']" /> No Discord webhook set yet -
        add one with the
        <button type="button" class="link-btn" @click="openWebhook">Webhook</button> button to
        publish reading lists.
      </div>

      <KitLoadingState
        v-if="bookclub.listsLoading && bookclub.lists.length === 0"
        label="Loading reading lists..."
      />
      <template v-else>
        <div v-if="bookclub.lists.length" class="list-rows">
          <ListRow v-for="list in bookclub.lists" :key="list.id">
            <KitTextField
              v-if="editingListId === list.id"
              v-model="editingTitle"
              aria-label="Rename reading list"
              class="w-full max-w-360"
              @keyup.enter="commitRename(list)"
              @keyup.esc="cancelRename()"
            />
            <button
              v-else
              type="button"
              class="book-club-list-title"
              @click="bookclub.selectList(list)"
            >
              {{ list.title }}
            </button>
            <template #actions>
              <template v-if="editingListId === list.id">
                <KitButton variant="success" size="small" @click="commitRename(list)">
                  Save
                </KitButton>
                <KitButton size="small" @click="cancelRename()"> Cancel </KitButton>
              </template>
              <template v-else>
                <KitButton
                  size="small"
                  :aria-label="`Open ${list.title}`"
                  @click="bookclub.selectList(list)"
                >
                  Open
                </KitButton>
                <KitIconButton
                  variant="primary"
                  size="small"
                  :label="`Publish ${list.title}`"
                  title="Publish"
                  :disabled="bookclub.publishing"
                  @click="bookclub.publishList(list)"
                >
                  <font-awesome-icon :icon="['fas', 'paper-plane']" />
                </KitIconButton>
                <KitIconButton
                  variant="success"
                  size="small"
                  :label="`Rename ${list.title}`"
                  title="Rename"
                  @click="startRename(list)"
                >
                  <font-awesome-icon :icon="['fas', 'pen-to-square']" />
                </KitIconButton>
                <KitIconButton
                  variant="danger"
                  size="small"
                  :label="`Delete ${list.title}`"
                  title="Delete"
                  @click="bookclub.deleteList(list)"
                >
                  <font-awesome-icon :icon="['fas', 'trash']" />
                </KitIconButton>
              </template>
            </template>
          </ListRow>
        </div>
        <KitEmptyState v-else title="No reading lists yet. Create one above." />
      </template>
    </ManagerView>
  </div>
</template>

<style scoped>
.book-club-list-title {
  padding-inline: 0;
  background: none;
  border: none;
  color: inherit;
  font-size: 1.05rem;
  font-weight: 700;
  cursor: pointer;
  text-align: left;
  flex: 1;
  min-width: 140px;
}

.book-club-list-title:hover {
  text-decoration: underline;
}

.book-club-item-sources {
  margin: 6px 0 0;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.book-club-source-link {
  white-space: nowrap;
}
</style>
