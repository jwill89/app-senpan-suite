<script setup lang="ts">
/**
 * Admin announcement create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what it says, the event it tells of, when it posts itself, and what its
 * Discord post shows besides.
 *
 * Every time in it is on the clock of the zone it names, not the admin's, and is sent as typed
 * with that zone (see the store).
 *
 * Hosted by the Announcements manager (AnnouncementsTab): it emits `saved` on a successful save
 * and `cancel` to go back.
 */
import { computed, ref, useId } from 'vue'
import {
  KitButton,
  KitFormField,
  KitIconButton,
  KitSegmentedControl,
  KitSelect,
  KitTextField,
  KitTimeField,
} from '@jwill89/shared-components-vue'
import EmojiPickerModal from '@/components/common/EmojiPickerModal.vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import DiscordPostPreview from './DiscordPostPreview.vue'
import EmbedColorField from './EmbedColorField.vue'
import TimeZoneSelect from './TimeZoneSelect.vue'
import WallClockPicker from './WallClockPicker.vue'
import { detailPartCount } from '@/lib/announcementDetails'
import { announcementPost } from '@/lib/discordPosts'
import {
  isPostButton,
  MAX_ANNOUNCEMENT_BUTTONS,
  useAnnouncementsStore,
  type AnnouncementButtonForm,
} from '@/stores/announcements'
import { DISCORD_TIME_FORMATS, type ScheduleKind } from '@/types/api'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const store = useAnnouncementsStore()

const SCHEDULES: { value: ScheduleKind; label: string; help: string }[] = [
  { value: '', label: 'By Hand', help: 'It posts when someone presses Send now.' },
  { value: 'once', label: 'Once', help: 'It posts itself one time.' },
  { value: 'daily', label: 'Daily', help: 'It posts itself every day.' },
  { value: 'weekly', label: 'Weekly', help: 'It posts itself on the same days each week.' },
  { value: 'monthly', label: 'Monthly', help: 'It posts itself on one day each month.' },
]
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, value) => ({
  value,
  label,
}))
const WEEKS = [
  { value: 1, label: 'First' },
  { value: 2, label: 'Second' },
  { value: 3, label: 'Third' },
  { value: 4, label: 'Fourth' },
  { value: -1, label: 'Last' },
]

const form = computed(() => store.form)
const recurring = computed(() => ['daily', 'weekly', 'monthly'].includes(form.value.scheduleKind))
const scheduleHelp = computed(
  () => SCHEDULES.find((s) => s.value === form.value.scheduleKind)?.help ?? '',
)
const types = computed(() => store.sortedTypes.map((t) => ({ value: t.id, label: t.name })))
const roles = computed(() => [
  { value: '', label: 'Nobody' },
  { value: 'everyone', label: '@everyone' },
  ...store.roles.map((r) => ({ value: `role:${String(r.id)}`, label: `@${r.name}` })),
])

/** How many parts Discord's limit on a field cuts the description into. */
const parts = computed(() => detailPartCount(form.value.details))

/** Whether a row holds something the post can't use, which saving would drop. */
function unfinished(button: AnnouncementButtonForm): boolean {
  return !!(button.label.trim() || button.url.trim() || button.emoji) && !isPostButton(button)
}

const problems = computed(() => {
  const f = form.value
  const days = f.scheduleKind === 'weekly' || f.scheduleKind === 'monthly'
  return {
    title: f.title.trim() ? '' : 'Give the announcement a title.',
    typeId: f.typeId ? '' : 'Pick the type it is posted as.',
    details: f.details.trim() ? '' : 'Say what it is about.',
    onceLocal: f.scheduleKind === 'once' && !f.onceLocal ? 'Set when it posts.' : '',
    weekdays: days && !f.weekdays.length ? 'Pick the day.' : '',
    timeLocal: recurring.value && !f.timeLocal ? 'Set the time.' : '',
    buttons: f.buttons.some(unfinished)
      ? 'Give each one its words and a whole link (https://...), or remove it.'
      : '',
  }
})

const buttonsProblem = useId()
/** The row whose emoji is being picked. */
const picking = ref<AnnouncementButtonForm | null>(null)
function pickEmoji(emoji: string): void {
  if (picking.value) {
    picking.value.emoji = emoji
  }
  picking.value = null
}

/** What Send now would post of it, a dynamic date moved to today. */
const post = computed(() => announcementPost(form.value, store.roles))
const tagged = computed(() =>
  Object.fromEntries(store.roles.map((role) => [role.roleId, { name: role.name }])),
)

async function save(): Promise<void> {
  if (await store.save()) {
    emit('saved')
  }
}
</script>

<template>
  <RecordForm
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Announcement' : 'New Announcement'"
    :icon="['fad', 'megaphone']"
    :form="form"
    save-label="Save Announcement"
    :saving="store.saving"
    :problems="problems"
    @save="save"
    @cancel="emit('cancel')"
  >
    <FormSection title="Basics">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Title" required :error="shown.title">
            <KitTextField
              v-bind="field"
              v-model="form.title"
              placeholder="Saturday Tea Social"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Type"
            required
            hint="Which channel it is posted to."
            :error="shown.typeId"
          >
            <KitSelect
              v-bind="field"
              :model-value="form.typeId || undefined"
              :options="types"
              placeholder="Pick a type"
              @update:model-value="form.typeId = $event"
            />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Description"
            required
            :hint="
              parts > 1
                ? `Longer than one part of a Discord post holds, so it posts as ${String(parts)}, one under another.`
                : undefined
            "
            :error="shown.details"
            group
          >
            <MarkdownEditor
              v-bind="field"
              v-model="form.details"
              dialect="discord"
              placeholder="The announcement body"
            />
          </KitFormField>
        </div>
        <FieldGroup label="Image" hint="Large, under its Discord post.">
          <ImagePicker v-model="form.image" value-key="url" />
        </FieldGroup>
      </div>
    </FormSection>

    <FormSection title="Event" description="When and where it is, for one that tells of an event.">
      <div class="form-columns form-columns--two">
        <KitFormField v-slot="field" label="Starts" group>
          <WallClockPicker v-bind="field" v-model="form.startLocal" :time-zone="form.timezone" />
        </KitFormField>
        <KitFormField v-slot="field" label="Ends" group>
          <WallClockPicker v-bind="field" v-model="form.endLocal" :time-zone="form.timezone" />
        </KitFormField>
        <KitFormField v-slot="field" label="Start Shown As">
          <KitSelect v-bind="field" v-model="form.startFormat" :options="DISCORD_TIME_FORMATS" />
        </KitFormField>
        <KitFormField v-slot="field" label="End Shown As">
          <KitSelect v-bind="field" v-model="form.endFormat" :options="DISCORD_TIME_FORMATS" />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Time Zone"
          hint="The clock every time here is on, the schedule's too."
        >
          <TimeZoneSelect v-bind="field" v-model="form.timezone" />
        </KitFormField>
        <KitFormField v-slot="field" label="Location">
          <KitTextField
            v-bind="field"
            v-model="form.location"
            placeholder="Discord - Voice Channel 1"
            autocomplete="off"
          />
        </KitFormField>
      </div>
      <OptionRow
        v-model="form.dynamicDates"
        label="Dynamic Dates"
        hint="Each post moves the start and end to the day it is sent, at the same times of day."
        :disabled="!form.startLocal"
      />
    </FormSection>

    <FormSection title="Schedule">
      <div class="form-flow">
        <KitFormField v-slot="field" label="Posts" :hint="scheduleHelp" group>
          <KitSegmentedControl v-bind="field" v-model="form.scheduleKind" :options="SCHEDULES" />
        </KitFormField>
        <KitFormField
          v-if="form.scheduleKind === 'once'"
          v-slot="field"
          label="Posts At"
          required
          :error="shown.onceLocal"
          class="form-flow-date"
          group
        >
          <WallClockPicker v-bind="field" v-model="form.onceLocal" :time-zone="form.timezone" />
        </KitFormField>
        <KitFormField
          v-if="recurring"
          v-slot="field"
          label="Time"
          required
          :error="shown.timeLocal"
          group
        >
          <KitTimeField v-bind="field" v-model="form.timeLocal" />
        </KitFormField>
        <KitFormField
          v-if="form.scheduleKind === 'weekly'"
          v-slot="field"
          label="On These Days"
          required
          :error="shown.weekdays"
          group
        >
          <KitSegmentedControl
            v-bind="field"
            v-model="form.weekdays"
            :options="WEEKDAYS"
            multiple
          />
        </KitFormField>
        <template v-if="form.scheduleKind === 'monthly'">
          <KitFormField v-slot="field" label="Week">
            <KitSelect v-bind="field" v-model="form.weekOfMonth" :options="WEEKS" />
          </KitFormField>
          <KitFormField v-slot="field" label="Weekday" required :error="shown.weekdays">
            <KitSelect
              v-bind="field"
              :model-value="form.weekdays[0]"
              :options="WEEKDAYS"
              placeholder="Pick a day"
              @update:model-value="form.weekdays = [$event]"
            />
          </KitFormField>
        </template>
      </div>
    </FormSection>

    <FormSection title="Discord Post">
      <div class="form-columns form-columns--two">
        <KitFormField
          v-slot="field"
          label="Tag a Role"
          hint="Above the post, so they are notified."
        >
          <KitSelect v-bind="field" v-model="form.mention" :options="roles" />
        </KitFormField>
        <EmbedColorField v-model="form.color" />
      </div>
      <FieldGroup
        label="Buttons"
        :hint="`Links under the post, up to ${String(MAX_ANNOUNCEMENT_BUTTONS)}.`"
      >
        <div class="record-rows">
          <div
            v-for="(button, i) in form.buttons"
            :key="button._uid"
            class="record-row record-row--link"
            role="group"
            :aria-label="button.label.trim() || `Button ${i + 1}`"
          >
            <KitButton
              :aria-label="button.emoji ? `Emoji: ${button.emoji}` : 'Pick an emoji'"
              @click="picking = button"
            >
              <span v-if="button.emoji">{{ button.emoji }}</span>
              <font-awesome-icon v-else :icon="['fad', 'face-smile']" />
            </KitButton>
            <KitFormField v-slot="field" label="Words">
              <KitTextField
                v-bind="field"
                v-model="button.label"
                :invalid="!!shown.buttons && unfinished(button)"
                :described-by="shown.buttons ? buttonsProblem : undefined"
                placeholder="Sign up"
                autocomplete="off"
              />
            </KitFormField>
            <KitFormField v-slot="field" label="Link">
              <KitTextField
                v-bind="field"
                v-model="button.url"
                :invalid="!!shown.buttons && unfinished(button)"
                :described-by="shown.buttons ? buttonsProblem : undefined"
                type="url"
                placeholder="https://..."
                autocomplete="off"
              />
            </KitFormField>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Remove ${button.label.trim() || `button ${i + 1}`}`"
              @click="store.removeButton(i)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
          <p v-if="shown.buttons" :id="buttonsProblem" class="record-rows-problem">
            {{ shown.buttons }}
          </p>
          <div>
            <KitButton
              variant="success"
              size="small"
              :disabled="form.buttons.length >= MAX_ANNOUNCEMENT_BUTTONS"
              @click="store.addButton()"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
              Add Button
            </KitButton>
          </div>
        </div>
      </FieldGroup>
      <FieldGroup label="Thumbnail" hint="Small, in the corner of its Discord post.">
        <ImagePicker v-model="form.thumbnail" value-key="url" />
      </FieldGroup>
    </FormSection>

    <DiscordPostPreview :post="post" :roles="tagged" />

    <EmojiPickerModal v-if="picking" allow-clear @select="pickEmoji" @close="picking = null" />
  </RecordForm>
</template>
