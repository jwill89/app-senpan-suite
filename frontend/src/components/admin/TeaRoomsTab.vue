<script setup lang="ts">
/**
 * Admin Tea Rooms manager (Senpan Tea House -> Tea Rooms). Three screens:
 *
 *   - list: a drag-orderable list of rooms (image + name + cost + where it stands)
 *     with per-row actions - post to Discord, toggle open/closed, toggle the
 *     discount, lock/unlock, edit, delete - plus a search box. Reordering
 *     persists like the Announcements list.
 *   - form: the create/edit form (TeaRoomFormTab), a Back sub-page.
 *   - webhook: set the single shared Discord webhook every room posts to.
 *
 * All state + actions come from the tea-rooms store.
 */
import { ref } from 'vue'
import {
  KitButton,
  KitDatePicker,
  KitDialog,
  KitFormField,
  KitIconButton,
} from '@jwill89/shared-components-vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import ListRow from '@/components/common/ui/ListRow.vue'
import OrderedList from '@/components/common/ui/OrderedList.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import TeaRoomFormTab from './TeaRoomFormTab.vue'
import WebhookForm from './WebhookForm.vue'
import { useTeaRoomsStore } from '@/stores/teaRooms'
import { useUiStore } from '@/stores/ui'
import { assetUrl } from '@/lib/assets'
import { momentLabel } from '@/lib/datetime'
import type { TeaRoom } from '@/api/client'

const store = useTeaRoomsStore()
const ui = useUiStore()

/**
 * The public (cross-origin) rooms API URL an external site fetches - the all-rooms
 * list, or one room when a room number is given (the public lookup key). Built from
 * the current origin so it points at whichever host serves the admin
 * (apps.senpan.cafe in production).
 */
function publicApiUrl(roomNumber?: string): string {
  const base = `${window.location.origin}/api/v1/tea-rooms/public`
  return roomNumber ? `${base}/${encodeURIComponent(roomNumber)}` : base
}
function copyApiLink(roomNumber?: string): void {
  ui.copyToClipboard(
    publicApiUrl(roomNumber),
    roomNumber ? "Room's API link copied" : 'All-rooms API link copied',
  )
}

type Screen = 'list' | 'form' | 'webhook'
const screen = ref<Screen>('list')

/** Cost line for a room, halved (50% off) with a note when discounted. */
function costText(t: TeaRoom): string {
  if (t.discounted) {
    return `${Math.floor(t.costPerHalfHour / 2).toLocaleString()} gil/half hour (50% off)`
  }
  return `${t.costPerHalfHour.toLocaleString()} gil/half hour`
}

/** Lock line for a room: when the lock lifts, or that it waits on a person. */
function lockText(t: TeaRoom): string {
  const at = momentLabel(t.lockedUntil)
  return at ? `Locked until ${at}` : 'Locked'
}

// -- Lock modal ---------------------------------------------------------------
// Locking asks for the unlock time up front, because a lock set without one is a
// lock somebody has to remember to lift. The field is optional all the same -
// blank locks the room until an admin says otherwise.
const lockTarget = ref<TeaRoom | null>(null)
const lockUntil = ref('')

function openLock(t: TeaRoom): void {
  lockTarget.value = t
  lockUntil.value = ''
}
async function submitLock(): Promise<void> {
  const t = lockTarget.value
  if (!t) {
    return
  }
  if (await store.lockRoom(t, lockUntil.value)) {
    lockTarget.value = null
  }
}

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  store.newTeaRoomForm()
  screen.value = 'form'
}
function openEdit(t: TeaRoom): void {
  store.editTeaRoom(t)
  screen.value = 'form'
}
function onFormDone(): void {
  screen.value = 'list'
}

function openWebhook(): void {
  screen.value = 'webhook'
}
async function submitWebhook(url: string): Promise<void> {
  if (await store.saveWebhook(url)) {
    screen.value = 'list'
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ---------------------------------------------------------------- -->
    <TeaRoomFormTab v-if="screen === 'form'" @saved="onFormDone" @cancel="onFormDone" />

    <!-- -- Webhook ------------------------------------------------------------- -->
    <WebhookForm
      v-else-if="screen === 'webhook'"
      system="Tea Rooms"
      note="Every tea room is posted to this one channel."
      :url="store.webhookUrl"
      :saving="store.savingWebhook"
      @save="submitWebhook"
      @cancel="screen = 'list'"
    />

    <!-- -- List ---------------------------------------------------------------- -->
    <ManagerView v-else title="Tea Rooms" :icon="['fad', 'booth-curtain']">
      <template #actions>
        <KitButton
          size="small"
          title="Copy the public API link for all rooms (for the Carrd site)"
          @click="copyApiLink()"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'link']" /></template> Copy API Link
        </KitButton>
        <KitButton size="small" @click="openWebhook">
          <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template> Webhook
        </KitButton>
        <KitButton variant="success" size="small" @click="openNew">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Tea Room
        </KitButton>
      </template>

      <template #toolbar>
        <SearchInput v-model="store.search" label="Search tea rooms" />
      </template>

      <div v-if="!store.webhookUrl && store.teaRooms.length" class="text-muted text-xs mb-12">
        <font-awesome-icon :icon="['fad', 'triangle-exclamation']" /> No Discord webhook set yet -
        add one with the
        <button type="button" class="link-btn" @click="openWebhook">Webhook</button> button to post
        rooms.
      </div>

      <OrderedList
        v-slot="{ row }"
        v-model="store.teaRooms"
        :shown="store.filteredTeaRooms"
        noun="tea rooms"
        :row-label="(item) => item.name"
        new-label="New Tea Room"
        :loading="store.loading"
        @reorder="store.reorder"
      >
        <ListRow>
          <template #media>
            <span
              class="list-row__swatch"
              :style="{ background: row.color || '#ff3131' }"
              aria-hidden="true"
            ></span>
            <img
              v-if="row.image"
              :src="assetUrl(row.image)"
              class="media-cover media-cover--wide"
              alt="Tea room image"
            />
            <div v-else class="media-cover media-cover--wide media-empty">
              <font-awesome-icon :icon="['fad', 'booth-curtain']" />
            </div>
          </template>

          <h3 class="list-row__title">
            {{ row.name }}
            <span v-if="row.roomNumber" class="text-muted fw-normal"
              >- Room {{ row.roomNumber }}</span
            >
          </h3>
          <p v-if="row.subtitle" class="text-sm text-muted list-row__meta">
            {{ row.subtitle }}
          </p>
          <p class="text-sm list-row__meta">
            <font-awesome-icon :icon="['fad', 'coins']" /> {{ costText(row) }}
          </p>
          <p class="list-row__meta status-line">
            <StatusText
              :tone="row.open ? 'success' : 'neutral'"
              :icon="['fas', row.open ? 'circle-check' : 'circle-xmark']"
            >
              {{ row.open ? 'Open' : 'Closed' }}
            </StatusText>
            <StatusText v-if="row.locked" tone="error" :icon="['fas', 'lock']">
              {{ lockText(row) }}
            </StatusText>
            <StatusText v-if="row.discounted" tone="warning" :icon="['fas', 'tag']">
              50% off
            </StatusText>
            <StatusText>{{ row.seasonal ? 'Seasonal' : 'Permanent' }}</StatusText>
            <StatusText v-if="row.lockable">Lockable</StatusText>
          </p>
          <p v-if="row.hashtags" class="text-sm text-muted list-row__meta">
            {{ row.hashtags }}
          </p>

          <template #actions>
            <KitButton
              variant="primary"
              size="small"
              :loading="store.postingId === row.id"
              title="Post to Discord now"
              @click="store.postRoom(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'paper-plane']" /></template> Post
            </KitButton>
            <KitButton
              size="small"
              :disabled="store.togglingId === row.id"
              :title="row.open ? 'Mark closed' : 'Mark open'"
              @click="store.toggleOpen(row)"
            >
              <template #icon
                ><font-awesome-icon :icon="['fas', row.open ? 'circle-xmark' : 'circle-check']"
              /></template>
              {{ row.open ? 'Close' : 'Open' }}
            </KitButton>
            <KitButton
              variant="warning"
              size="small"
              :disabled="store.togglingId === row.id"
              :title="row.discounted ? 'Remove discount' : 'Mark discounted (50% off)'"
              @click="store.toggleDiscounted(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'tag']" /></template>
              {{ row.discounted ? 'Undiscount' : 'Discount' }}
            </KitButton>
            <KitButton
              variant="primary"
              size="small"
              :disabled="store.togglingId === row.id"
              :title="row.locked ? 'Unlock this room now' : 'Lock this room'"
              @click="row.locked ? store.unlockRoom(row) : openLock(row)"
            >
              <template #icon
                ><font-awesome-icon :icon="['fas', row.locked ? 'lock-open' : 'lock']"
              /></template>
              {{ row.locked ? 'Unlock' : 'Lock' }}
            </KitButton>
            <span class="list-row__icons">
              <KitIconButton
                size="small"
                :label="`Copy ${row.name}'s API link`"
                title="Copy this room's API link"
                @click="copyApiLink(row.roomNumber)"
              >
                <font-awesome-icon :icon="['fas', 'link']" />
              </KitIconButton>
              <KitIconButton
                variant="success"
                size="small"
                :label="`Edit ${row.name}`"
                title="Edit"
                @click="openEdit(row)"
              >
                <font-awesome-icon :icon="['fas', 'pen-to-square']" />
              </KitIconButton>
              <KitIconButton
                variant="danger"
                size="small"
                :label="`Delete ${row.name}`"
                title="Delete"
                @click="store.deleteTeaRoom(row)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </KitIconButton>
            </span>
          </template>
        </ListRow>
      </OrderedList>
    </ManagerView>

    <!-- -- Lock a room --------------------------------------------------------- -->
    <KitDialog
      v-if="lockTarget"
      open
      :title="`Lock ${lockTarget.name}`"
      submit-label="Lock Room"
      :busy="store.togglingId !== null"
      @submit="submitLock"
      @update:open="lockTarget = null"
    >
      <KitFormField
        v-slot="field"
        group
        label="Unlock at"
        hint="When the lock lifts on its own. Leave empty to keep the room locked until someone unlocks it."
      >
        <KitDatePicker v-bind="field" v-model="lockUntil" time />
      </KitFormField>
    </KitDialog>
  </div>
</template>
