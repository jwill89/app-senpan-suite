<script setup lang="ts">
/**
 * A gpose booth's sign-ups, as staff work them. They stay workable once the booth closes.
 *
 *   - In Line (a basic booth, in the order people signed up) or Booked (a timeslot booth, by
 *     time): Call alerts the person on their dashboard and the booth's page.
 *   - Waitlist: called up, or at a timeslot booth put into a time their shoot fits now, a
 *     no-show's freed slot among them.
 *   - Finished: any can be put back as waiting, and a completed one takes its gpose, which
 *     the visitor views and downloads for a day before it is deleted.
 */
import { computed, reactive, ref, useTemplateRef } from 'vue'
import {
  KitButton,
  KitDataTable,
  KitIconButton,
  KitLoadingState,
  KitSelect,
  type KitBadgeTone,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { formatGposeSlot, formatGposeTime, gposePriceLabel, useGposeStore } from '@/stores/gpose'
import { participantLabel } from '@/lib/participant'
import { momentLabel } from '@/lib/datetime'
import { ACTIONS, momentColumn } from '@/lib/tables'
import type { GposeBooth, GposeSignup } from '@/api/client'

const props = defineProps<{ booth: GposeBooth }>()
const gpose = useGposeStore()

const timeslot = computed(() => props.booth.mode === 'timeslot')
/** Whether the booth posts its gposes to a Discord channel. */
const hooked = computed(() => !!props.booth.webhookUrl)
/** A change is being sent, and it can move others: every row waits for it. */
const busy = computed(() => gpose.changing !== null)

// -- The three lists ----------------------------------------------------------
/** In line (basic) or booked (timeslot): waiting and holding a place or slot. */
const booked = computed(() => {
  const rows = gpose.signups.filter((s) => s.status === 'waiting' && !s.waitlisted)
  return timeslot.value
    ? rows.sort((a, b) => (a.slotStart ?? '').localeCompare(b.slotStart ?? ''))
    : rows
})
const waitlist = computed(() => gpose.signups.filter((s) => s.status === 'waiting' && s.waitlisted))
const finished = computed(() => gpose.signups.filter((s) => s.status !== 'waiting'))

const STATUS: Record<GposeSignup['status'], { label: string; tone: KitBadgeTone }> = {
  waiting: { label: 'Waiting', tone: 'info' },
  completed: { label: 'Completed', tone: 'success' },
  no_show: { label: 'No-show', tone: 'error' },
  canceled: { label: 'Canceled', tone: 'neutral' },
}

const PLACE: KitColumn<GposeSignup> = { key: 'position', label: '#', sortable: true }
const WHO: KitColumn<GposeSignup> = {
  key: 'characterName',
  label: 'Character',
  rowHeader: true,
  sortable: true,
  text: (s) => participantLabel(s.characterName, s.world),
}
const TYPE: KitColumn<GposeSignup> = { key: 'typeName', label: 'Type', sortable: true }
const PAID: KitColumn<GposeSignup> = {
  key: 'paid',
  label: 'Paid',
  text: (s) => (s.price ? (s.paid ? 'Paid' : 'Unpaid') : '-'),
}
const SIGNED_UP = momentColumn<GposeSignup>('createdAt', 'Signed Up', (s) => s.createdAt)
const TIME: KitColumn<GposeSignup> = {
  key: 'slotStart',
  label: 'Time',
  sortable: true,
  text: slotLabel,
  sortValue: (s) => s.slotStart,
}
const bookedColumns = computed(() => [
  timeslot.value ? TIME : PLACE,
  WHO,
  TYPE,
  ...(timeslot.value ? [] : [SIGNED_UP]),
  PAID,
  ACTIONS,
])
const waitlistColumns = [PLACE, WHO, TYPE, SIGNED_UP, ACTIONS]
const finishedColumns = computed<KitColumn<GposeSignup>[]>(() => [
  WHO,
  { key: 'status', label: 'Status', sortable: true, text: (s) => STATUS[s.status].label },
  TYPE,
  ...(timeslot.value ? [TIME] : []),
  PAID,
  { key: 'photo', label: 'Gpose', text: (s) => (s.photoUrl ? 'Sent' : '') },
  ACTIONS,
])

/** When a booking is, or that it never left the waitlist. */
function slotLabel(s: GposeSignup): string {
  return s.slotStart ? formatGposeSlot(s.slotStart, s.slotEnd) : 'Waitlist'
}

/** What a sign-up is for, under its type: its price, and its length at a timeslot booth. */
function typeNote(s: GposeSignup): string {
  return [gposePriceLabel(s.price), s.minutes ? `${s.minutes} min` : ''].filter(Boolean).join(', ')
}

// -- Putting a waitlisted person into a time ----------------------------------
/** The start time picked for each waitlisted sign-up, by its id. */
const assignTo = reactive(new Map<number, string>())

function startsFor(s: GposeSignup): { value: string; label: string }[] {
  return s.assignableStarts.map((at) => ({ value: at, label: formatGposeTime(at) }))
}
function assignChoice(s: GposeSignup): string {
  const picked = assignTo.get(s.id)
  return picked && s.assignableStarts.includes(picked) ? picked : (s.assignableStarts[0] ?? '')
}
async function assign(s: GposeSignup): Promise<void> {
  const at = assignChoice(s)
  if (at && (await gpose.changeSignup(s, { slotStart: at }))) {
    assignTo.delete(s.id)
  }
}

// -- Gposes -------------------------------------------------------------------
/** The pictures a gpose is taken in, as the server judges them. */
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp'

/** The hidden file input behind every Upload and Replace button, and the sign-up the pick is
 *  for: a bare file input can't be themed. */
const photoInput = useTemplateRef<HTMLInputElement>('photoInput')
const photoFor = ref<GposeSignup | null>(null)

function pickPhoto(s: GposeSignup): void {
  photoFor.value = s
  photoInput.value?.click()
}

async function onPhotoPicked(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  const s = photoFor.value
  input.value = ''
  photoFor.value = null
  if (file && s) {
    await gpose.uploadPhoto(s, file)
  }
}
</script>

<template>
  <div class="record-sections">
    <section>
      <h2 class="section-heading">
        <font-awesome-icon :icon="['fad', 'camera-retro']" />
        {{ timeslot ? 'Booked' : 'In Line' }} ({{ booked.length }})
      </h2>
      <KitDataTable
        :rows="booked"
        :columns="bookedColumns"
        row-key="id"
        :label="timeslot ? 'Booked' : 'In line'"
        stack-below="57rem"
        :loading="gpose.signupsLoading"
        :empty-title="timeslot ? 'No bookings waiting' : 'Nobody in line'"
      >
        <template #cell-slotStart="{ row }">
          <MomentText :text="slotLabel(row)" />
        </template>
        <template #cell-characterName="{ row }">
          {{ participantLabel(row.characterName, row.world) }}
          <StatusText v-if="row.calledAt" tone="warning" :icon="['fas', 'bell']">
            Called
          </StatusText>
        </template>
        <template #cell-typeName="{ row }">
          {{ row.typeName }}
          <span v-if="typeNote(row)" class="record-list__under">{{ typeNote(row) }}</span>
        </template>
        <template #cell-paid="{ row }">
          <KitButton
            v-if="row.price"
            size="small"
            :variant="row.paid ? 'success' : 'secondary'"
            :disabled="busy"
            :aria-label="`${row.characterName}: ${row.paid ? 'Paid' : 'Unpaid'}`"
            @click="gpose.changeSignup(row, { paid: !row.paid })"
          >
            {{ row.paid ? 'Paid' : 'Unpaid' }}
          </KitButton>
          <template v-else>-</template>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitButton
              v-if="!timeslot"
              size="small"
              variant="primary"
              :disabled="busy"
              title="Alerts them on their festival dashboard and the booth's page"
              @click="gpose.callSignup(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'bell']" /></template>
              Call
            </KitButton>
            <KitButton
              size="small"
              variant="success"
              :disabled="busy"
              @click="gpose.setSignupStatus(row, 'completed')"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template>
              Complete
            </KitButton>
            <KitButton
              size="small"
              variant="warning"
              :disabled="busy"
              @click="gpose.setSignupStatus(row, 'no_show')"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'user-xmark']" /></template>
              No-Show
            </KitButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Cancel ${row.characterName}'s sign-up`"
              :disabled="busy"
              @click="gpose.setSignupStatus(row, 'canceled')"
            >
              <font-awesome-icon :icon="['fas', 'ban']" />
            </KitIconButton>
          </div>
        </template>
        <template #cell-createdAt="{ row }">
          <MomentText :text="momentLabel(row.createdAt)" />
        </template>
      </KitDataTable>
    </section>

    <section v-if="booth.maxWaitlist > 0 || waitlist.length">
      <h2 class="section-heading">
        <font-awesome-icon :icon="['fad', 'clipboard-list']" /> Waitlist ({{ waitlist.length }})
      </h2>
      <KitDataTable
        :rows="waitlist"
        :columns="waitlistColumns"
        row-key="id"
        label="Waitlist"
        stack-below="57rem"
        :loading="gpose.signupsLoading"
        empty-title="Nobody on the waitlist"
      >
        <template #cell-characterName="{ row }">
          {{ participantLabel(row.characterName, row.world) }}
          <StatusText v-if="row.calledAt" tone="warning" :icon="['fas', 'bell']">
            Called
          </StatusText>
        </template>
        <template #cell-typeName="{ row }">
          {{ row.typeName }}
          <span v-if="typeNote(row)" class="record-list__under">{{ typeNote(row) }}</span>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <template v-if="timeslot">
              <KitSelect
                v-if="row.assignableStarts.length"
                :model-value="assignChoice(row)"
                :options="startsFor(row)"
                :aria-label="`Time for ${row.characterName}`"
                @update:model-value="assignTo.set(row.id, $event)"
              />
              <span v-else class="record-row-note">No time fits yet</span>
              <KitButton
                size="small"
                variant="primary"
                :disabled="busy || !row.assignableStarts.length"
                @click="assign(row)"
              >
                <template #icon><font-awesome-icon :icon="['fas', 'calendar-check']" /></template>
                Assign
              </KitButton>
            </template>
            <KitButton
              v-else
              size="small"
              variant="primary"
              :disabled="busy"
              title="Alerts them on their festival dashboard and the booth's page"
              @click="gpose.callSignup(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'bell']" /></template>
              Call
            </KitButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Cancel ${row.characterName}'s sign-up`"
              :disabled="busy"
              @click="gpose.setSignupStatus(row, 'canceled')"
            >
              <font-awesome-icon :icon="['fas', 'ban']" />
            </KitIconButton>
          </div>
        </template>
        <template #cell-createdAt="{ row }">
          <MomentText :text="momentLabel(row.createdAt)" />
        </template>
      </KitDataTable>
    </section>

    <section v-if="finished.length">
      <h2 class="section-heading">
        <font-awesome-icon :icon="['fad', 'circle-check']" /> Finished ({{ finished.length }})
      </h2>
      <KitDataTable
        :rows="finished"
        :columns="finishedColumns"
        row-key="id"
        label="Finished"
        :searchable="finished.length > 10"
        :page-size="25"
        stack-below="57rem"
      >
        <template #cell-slotStart="{ row }">
          <MomentText :text="slotLabel(row)" />
        </template>
        <template #cell-status="{ row }">
          <StatusText :tone="STATUS[row.status].tone">{{ STATUS[row.status].label }}</StatusText>
          <template v-if="row.placeKept">
            <span class="record-list__under">Place kept</span>
            <KitButton
              size="small"
              variant="primary"
              :disabled="busy"
              title="Opens their place back up for someone else"
              @click="gpose.freePlace(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'lock-open']" /></template>
              Free Place
            </KitButton>
          </template>
        </template>
        <template #cell-typeName="{ row }">
          {{ row.typeName }}
          <span v-if="typeNote(row)" class="record-list__under">{{ typeNote(row) }}</span>
        </template>
        <template #cell-paid="{ row }">
          <KitButton
            v-if="row.price"
            size="small"
            :variant="row.paid ? 'success' : 'secondary'"
            :disabled="busy"
            :aria-label="`${row.characterName}: ${row.paid ? 'Paid' : 'Unpaid'}`"
            @click="gpose.changeSignup(row, { paid: !row.paid })"
          >
            {{ row.paid ? 'Paid' : 'Unpaid' }}
          </KitButton>
          <template v-else>-</template>
        </template>
        <template #cell-photo="{ row }">
          <template v-if="row.status !== 'completed'">-</template>
          <KitLoadingState
            v-else-if="gpose.photoUploading === row.id"
            :label="`Uploading... ${gpose.photoProgress}%`"
          />
          <template v-else-if="row.photoUrl">
            <div class="record-buttons record-buttons--start">
              <KitButton
                size="small"
                :href="row.photoUrl"
                target="_blank"
                rel="noopener"
                :aria-label="`View ${row.characterName}'s gpose`"
                title="View"
              >
                <template #icon><font-awesome-icon :icon="['fas', 'eye']" /></template>
              </KitButton>
              <KitIconButton
                variant="secondary"
                size="small"
                :label="`Replace ${row.characterName}'s gpose`"
                :disabled="gpose.photoUploading !== null"
                @click="pickPhoto(row)"
              >
                <font-awesome-icon :icon="['fas', 'rotate']" />
              </KitIconButton>
              <KitIconButton
                variant="danger"
                size="small"
                :label="`Delete ${row.characterName}'s gpose`"
                @click="gpose.deletePhoto(row)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </KitIconButton>
              <KitButton
                v-if="hooked && !row.photoPosted"
                size="small"
                variant="primary"
                :disabled="gpose.photoPosting !== null"
                :aria-label="`Post ${row.characterName}'s gpose to Discord`"
                title="Posting it failed: post it again"
                @click="gpose.postPhoto(row)"
              >
                <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template>
                Post
              </KitButton>
            </div>
            <span class="record-list__under">
              {{ hooked && row.photoPosted ? 'Posted to Discord, until' : 'Until' }}
              <MomentText :text="formatGposeTime(row.photoExpiresAt)" />
            </span>
          </template>
          <KitButton
            v-else
            size="small"
            variant="primary"
            :disabled="gpose.photoUploading !== null"
            :aria-label="`Upload ${row.characterName}'s gpose`"
            title="They can download it for a day"
            @click="pickPhoto(row)"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'upload']" /></template>
            Upload
          </KitButton>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitButton
              size="small"
              :disabled="busy"
              title="Puts them back as waiting"
              @click="gpose.setSignupStatus(row, 'waiting')"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'arrow-rotate-left']" /></template>
              Undo
            </KitButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${row.characterName}'s sign-up`"
              @click="gpose.deleteSignup(row)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
        </template>
      </KitDataTable>
      <input
        ref="photoInput"
        type="file"
        :accept="PHOTO_ACCEPT"
        aria-label="Gpose image"
        hidden
        @change="onPhotoPicked"
      />
    </section>
  </div>
</template>
