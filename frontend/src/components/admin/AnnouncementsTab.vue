<script setup lang="ts">
/**
 * Admin Announcements tab - the first item under "Senpan Tea House".
 *
 * List-first: the default screen shows existing announcements (with a search box), in an order
 * dragged by hand. An announcement (AnnouncementFormTab), the types it can be posted as and the
 * Discord roles it can tag each open as a screen of their own, by `screen`.
 *
 * An announcement can be sent now, have its next occurrences skipped, edited or deleted from its
 * row. Its times are shown in its own zone.
 */
import { computed, ref } from 'vue'
import {
  KitButton,
  KitDialog,
  KitEmptyState,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitSelect,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import ListRow from '@/components/common/ui/ListRow.vue'
import OrderedList from '@/components/common/ui/OrderedList.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import AnnouncementFormTab from './AnnouncementFormTab.vue'
import AnnouncementRoleForm from './AnnouncementRoleForm.vue'
import AnnouncementTypeForm from './AnnouncementTypeForm.vue'
import { useAnnouncementsStore } from '@/stores/announcements'
import { formatServerTimestamp } from '@/lib/datetime'
import { zoneLabel } from '@/lib/wallClock'
import type { Announcement, AnnouncementType, AnnouncementRole } from '@/api/client'

const store = useAnnouncementsStore()

/** Which full-tab screen is showing. */
type Screen = 'list' | 'form' | 'types' | 'type-form' | 'roles' | 'role-form'
const screen = ref<Screen>('list')

const hasTypes = computed(() => store.types.length > 0)

const typeName = (a: Announcement): string =>
  a.typeName || store.types.find((t) => t.id === a.typeId)?.name || '-'

/** Format a stored UTC instant in the announcement's own timezone. */
function inZone(iso: string | null, tz: string): string {
  if (!iso) {
    return ''
  }
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: tz || undefined,
    })
  } catch {
    return formatServerTimestamp(iso)
  }
}

/** When an announcement's event is, the line breaking only between its start and its end. */
function eventTimes(a: Announcement): string {
  return [a.startAt, a.endAt]
    .filter((at) => at !== null)
    .map((at) => inZone(at, a.timezone).replaceAll(' ', '\u00a0'))
    .join(' - ')
}

const SCHEDULE_NAMES: Partial<Record<string, string>> = {
  once: 'One time',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
}

/** How an announcement posts itself, and when it next will. */
function scheduleLabel(a: Announcement): string {
  const kind = SCHEDULE_NAMES[a.scheduleKind] ?? ''
  return a.nextPostAt ? `${kind} - next ${inZone(a.nextPostAt, a.timezone)}` : kind
}

function maskWebhook(url: string): string {
  if (!url) {
    return 'No webhook set'
  }
  return `...${url.slice(-6)}`
}

// -- Skip upcoming occurrences ------------------------------------------------
/** The announcement whose skip dialog is open (null = closed). */
const skipTarget = ref<Announcement | null>(null)
const skipValue = ref(1)
/** Guards the Save button: the field is a number input, so it can be emptied. */
const skipValueValid = computed(
  () => Number.isInteger(skipValue.value) && skipValue.value >= 0 && skipValue.value <= 52,
)

/** Opens the dialog seeded with what's already pending (or 1 for a fresh skip). */
function openSkip(a: Announcement): void {
  skipTarget.value = a
  skipValue.value = a.skipCount > 0 ? a.skipCount : 1
}

async function submitSkip(): Promise<void> {
  const a = skipTarget.value
  if (!a || !skipValueValid.value) {
    return
  }
  if (await store.setSkip(a, skipValue.value)) {
    skipTarget.value = null
  }
}

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  store.resetForm()
  screen.value = 'form'
}
function openEdit(a: Announcement): void {
  store.editAnnouncement(a)
  screen.value = 'form'
}
function backToList(): void {
  store.resetForm()
  screen.value = 'list'
}

function openTypes(): void {
  store.resetTypeForm()
  screen.value = 'types'
}
function openNewType(): void {
  store.resetTypeForm()
  screen.value = 'type-form'
}
function openEditType(t: AnnouncementType): void {
  store.editType(t)
  screen.value = 'type-form'
}

function openRoles(): void {
  store.resetRoleForm()
  screen.value = 'roles'
}
function openNewRole(): void {
  store.resetRoleForm()
  screen.value = 'role-form'
}
function openEditRole(r: AnnouncementRole): void {
  store.editRole(r)
  screen.value = 'role-form'
}
</script>

<template>
  <div class="tab-body">
    <!-- -- List ------------------------------------------------------------- -->
    <ManagerView v-if="screen === 'list'" title="Announcements" :icon="['fad', 'megaphone']">
      <template #actions>
        <KitButton size="small" @click="openTypes()">
          <template #icon><font-awesome-icon :icon="['fad', 'folder-open']" /></template> Manage
          Types
        </KitButton>
        <KitButton size="small" @click="openRoles()">
          <template #icon><font-awesome-icon :icon="['fad', 'at']" /></template> Manage Roles
        </KitButton>
        <KitButton variant="success" size="small" @click="openNew()">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Announcement
        </KitButton>
      </template>

      <template #toolbar>
        <SearchInput v-model="store.search" label="Search announcements" />
        <KitFormField v-slot="field" label="Type" class="manager-filter"
          ><KitSelect
            v-model="store.typeFilter"
            v-bind="field"
            :options="[
              { value: 0, label: 'All types' },
              ...store.sortedTypes.map((t) => ({ value: t.id, label: t.name })),
            ]"
        /></KitFormField>
      </template>

      <KitEmptyState
        v-if="!hasTypes"
        title="Add an announcement type first"
        message="Every announcement posts through a type, which holds its Discord channel's webhook."
      >
        <template #actions>
          <KitButton variant="primary" @click="openTypes()">Manage Types</KitButton>
        </template>
      </KitEmptyState>

      <OrderedList
        v-slot="{ row }"
        v-model="store.announcements"
        :shown="store.filteredAnnouncements"
        noun="announcements"
        :row-label="(item) => item.title"
        new-label="New Announcement"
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
              :src="row.image"
              class="media-cover media-cover--wide"
              alt="Announcement image"
            />
            <div v-else class="media-cover media-cover--wide media-empty">
              <font-awesome-icon :icon="['fad', 'image']" />
            </div>
          </template>

          <h3 class="list-row__title">{{ row.title }}</h3>
          <p class="text-sm text-muted list-row__meta">
            <font-awesome-icon :icon="['fad', 'folder-open']" /> {{ typeName(row) }}
          </p>
          <p v-if="row.startAt" class="text-sm list-row__meta">
            <font-awesome-icon :icon="['fad', 'calendar-days']" />
            {{ eventTimes(row) }}
            <span v-if="row.timezone" class="text-muted">({{ zoneLabel(row.timezone) }})</span>
          </p>
          <p class="list-row__meta status-line">
            <StatusText v-if="row.scheduleKind" tone="info" :icon="['fad', 'clock']">
              {{ scheduleLabel(row) }}
            </StatusText>
            <StatusText v-else>Manual only</StatusText>
            <StatusText v-if="row.skipCount > 0" tone="warning" :icon="['fas', 'forward-step']">
              {{ row.skipCount === 1 ? 'Next skipped' : `Next ${row.skipCount} skipped` }}
            </StatusText>
          </p>

          <template #actions>
            <KitButton
              variant="primary"
              size="small"
              :loading="store.sendingId === row.id"
              title="Post to Discord now"
              @click="store.sendNow(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'paper-plane']" /></template> Send
              now
            </KitButton>
            <KitButton
              v-if="row.scheduleKind && row.nextPostAt"
              variant="warning"
              size="small"
              :disabled="store.skippingId === row.id"
              title="Skip one or more upcoming occurrences"
              @click="openSkip(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'forward-step']" /></template>
              {{ row.skipCount > 0 ? 'Change skip' : 'Skip' }}
            </KitButton>
            <span class="list-row__icons">
              <KitIconButton
                variant="success"
                size="small"
                :label="`Edit ${row.title}`"
                title="Edit"
                @click="openEdit(row)"
              >
                <font-awesome-icon :icon="['fas', 'pen-to-square']" />
              </KitIconButton>
              <KitIconButton
                variant="danger"
                size="small"
                :label="`Delete ${row.title}`"
                title="Delete"
                @click="store.deleteAnnouncement(row)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </KitIconButton>
            </span>
          </template>
        </ListRow>
      </OrderedList>
    </ManagerView>

    <!-- -- Announcement form ------------------------------------------------ -->
    <AnnouncementFormTab
      v-else-if="screen === 'form'"
      @saved="screen = 'list'"
      @cancel="backToList()"
    />

    <!-- -- Types list ------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'types'">
      <SubPageHeader
        title="Announcement Types"
        :icon="['fad', 'folder-open']"
        @back="screen = 'list'"
      />
      <div class="flex-toolbar flex-end mb-16">
        <KitButton variant="success" size="small" @click="openNewType()">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Type
        </KitButton>
      </div>

      <div v-if="store.types.length" class="list-rows">
        <ListRow v-for="t in store.sortedTypes" :key="t.id">
          <h3 class="list-row__title">{{ t.name }}</h3>
          <p class="text-sm text-muted">
            <font-awesome-icon :icon="['fab', 'discord']" /> {{ maskWebhook(t.webhookUrl) }}
          </p>
          <template #actions>
            <KitIconButton
              variant="success"
              size="small"
              :label="`Edit ${t.name}`"
              title="Edit"
              @click="openEditType(t)"
            >
              <font-awesome-icon :icon="['fas', 'pen-to-square']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${t.name}`"
              title="Delete"
              @click="store.deleteType(t)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </template>
        </ListRow>
      </div>
      <KitEmptyState v-else title="No types yet. Add one with “New Type”." />
    </AdminPanel>

    <!-- -- Type form -------------------------------------------------------- -->
    <AnnouncementTypeForm
      v-else-if="screen === 'type-form'"
      @saved="screen = 'types'"
      @cancel="screen = 'types'"
    />

    <!-- -- Roles list ------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'roles'">
      <SubPageHeader title="Taggable Roles" :icon="['fad', 'at']" @back="screen = 'list'" />
      <p class="text-muted text-sm mb-16">
        Roles available to tag on an announcement. Each is a group name plus its Discord role ID
        (enable Developer Mode in Discord, right-click a role -> “Copy Role ID”).
      </p>
      <div class="flex-toolbar flex-end mb-16">
        <KitButton variant="success" size="small" @click="openNewRole()">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Role
        </KitButton>
      </div>

      <div v-if="store.roles.length" class="list-rows">
        <ListRow v-for="r in store.roles" :key="r.id">
          <h3 class="list-row__title">{{ r.name }}</h3>
          <p class="text-sm text-muted">
            <font-awesome-icon :icon="['fad', 'at']" /> {{ r.roleId }}
          </p>
          <template #actions>
            <KitIconButton
              variant="success"
              size="small"
              :label="`Edit ${r.name}`"
              title="Edit"
              @click="openEditRole(r)"
            >
              <font-awesome-icon :icon="['fas', 'pen-to-square']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${r.name}`"
              title="Delete"
              @click="store.deleteRole(r)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </template>
        </ListRow>
      </div>
      <KitEmptyState v-else title="No roles yet. Add one with “New Role”." />
    </AdminPanel>

    <!-- -- Role form -------------------------------------------------------- -->
    <AnnouncementRoleForm
      v-else-if="screen === 'role-form'"
      @saved="screen = 'roles'"
      @cancel="screen = 'roles'"
    />

    <!-- How many upcoming occurrences to skip. A count rather than a toggle so a
         Friday+Saturday announcement can sit out a whole weekend in one go, and
         setting 0 undoes a mis-click. -->
    <KitDialog
      v-if="skipTarget"
      open
      title="Skip Occurrences"
      width="narrow"
      :description="`How many upcoming postings of ${skipTarget.title} should be skipped? Each skipped posting uses one up. Set 0 to post as scheduled.`"
      submit-label="Save"
      :busy="store.skippingId === skipTarget.id"
      @submit="submitSkip"
      @update:open="skipTarget = null"
    >
      <KitFormField v-slot="field" label="Occurrences to skip">
        <KitNumberField
          v-bind="field"
          :model-value="skipValue"
          :min="0"
          :max="52"
          @update:model-value="skipValue = $event ?? 0"
        />
      </KitFormField>
    </KitDialog>
  </div>
</template>
