<script setup lang="ts">
/**
 * One gpose booth as a visitor sees it: what it offers and for how much, where they
 * stand in it, and a sign-up form. The booth's own page and the festival dashboard
 * both render it.
 *
 * A basic booth puts them next in line, or on its waitlist once its places are taken;
 * a timeslot booth offers the start times the server says each type fits, and the
 * waitlist beside them. On the dashboard the visitor is already known, so the form
 * doesn't ask who they are. The booth's example gposes sit above the form.
 *
 * Once a shoot is done, staff may upload its gpose: it shows under that sign-up to view
 * and download, for a day. The dashboard keeps a closed booth while one lasts, with no
 * form. Past its sign-up window a booth shows no form either, while the people already
 * in line keep their places in view.
 */
import { computed, ref, useTemplateRef, watch } from 'vue'
import {
  KitAlert,
  KitButton,
  KitCheckbox,
  KitFormField,
  KitSelect,
  KitTextField,
  KitTurnstileWidget,
  type KitBadgeTone,
} from '@jwill89/shared-components-vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import type { PublicGposeBooth, PublicGposeSignup } from '@/api/client'
import { assetUrl } from '@/lib/assets'
import { formatGposeTime, gposePriceLabel, gposeStanding, useGposeStore } from '@/stores/gpose'

const props = withDefaults(
  defineProps<{
    booth: PublicGposeBooth
    signups: readonly PublicGposeSignup[]
    /** Who the visitor is, when the page knows: it fills the form in. */
    visitorName?: string
    visitorWorld?: string
    /** The visitor can't be changed here (the dashboard says who they are). */
    fixedVisitor?: boolean
    /** Cloudflare Turnstile site key ('' = the check is off). */
    turnstileSiteKey: string
    /** The booth takes no sign-ups: the dashboard shows it for a gpose still there. */
    closed?: boolean
    /**
     * The title's heading level: 3 under the dashboard's section heading, 2 right under
     * the booth page's own title, so the outline never skips a level. The panel's own
     * sections sit one below it.
     */
    headingLevel?: 2 | 3
  }>(),
  { visitorName: '', visitorWorld: '', fixedVisitor: false, closed: false, headingLevel: 3 },
)

const emit = defineEmits<{
  'signed-up': [signup: PublicGposeSignup, name: string, world: string]
}>()

const store = useGposeStore()

const STATUS_TONE: Record<string, KitBadgeTone> = {
  waiting: 'info',
  completed: 'success',
  no_show: 'error',
  canceled: 'neutral',
}

/** The heading each of the panel's sections takes, one below its title. */
const sectionLevel = computed<3 | 4>(() => (props.headingLevel === 2 ? 3 : 4))
const sectionHeading = computed(() => `h${sectionLevel.value}`)
const timeslot = computed(() => props.booth.mode === 'timeslot')
const knownVisitor = computed(
  () => props.fixedVisitor && !!props.visitorName && !!props.visitorWorld,
)
const waiting = computed(() => props.signups.filter((s) => s.status === 'waiting').length)
const atLimit = computed(() => waiting.value >= props.booth.perPerson)

const name = ref(props.visitorName)
const world = ref(props.visitorWorld)
const typeId = ref(props.booth.types[0]?.typeId ?? 0)
const slotStart = ref('')
const joinWaitlist = ref(false)
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('turnstile')

const chosen = computed(() => props.booth.types.find((t) => t.typeId === typeId.value))
/** The times the chosen type can start, as the server offered them. */
const starts = computed(() => chosen.value?.starts ?? [])
const hasWaitlist = computed(() => props.booth.maxWaitlist > 0 && props.booth.waitlistLeft > 0)

// The first free time is picked to start with; a time picked for one type may not
// fit another, and a list re-read may drop it.
watch(
  [typeId, starts],
  () => {
    if (!starts.value.includes(slotStart.value)) {
      slotStart.value = starts.value[0] ?? ''
    }
  },
  { immediate: true },
)
watch(
  () => [props.visitorName, props.visitorWorld] as const,
  ([n, w]) => {
    if (props.fixedVisitor || !name.value) {
      name.value = n
    }
    if (props.fixedVisitor || !world.value) {
      world.value = w
    }
  },
)

/** Whether there is anywhere for a new sign-up to go. */
const open = computed(() => {
  if (timeslot.value) {
    return props.booth.types.some((t) => t.starts.length > 0) || hasWaitlist.value
  }
  return props.booth.placesLeft > 0 || hasWaitlist.value
})

const ready = computed(
  () =>
    !!chosen.value &&
    !!name.value.trim() &&
    !!world.value.trim() &&
    (!props.turnstileSiteKey || !!turnstileToken.value) &&
    (!timeslot.value || joinWaitlist.value || !!slotStart.value),
)

function typeLabel(t: { name: string; price: number; minutes: number }): string {
  const parts = [t.name]
  if (t.minutes) {
    parts.push(`${t.minutes} min`)
  }
  const price = gposePriceLabel(t.price)
  if (price) {
    parts.push(price)
  }
  return parts.join(' - ')
}

async function submit(): Promise<void> {
  const n = name.value.trim()
  const w = world.value.trim()
  const made = await store.signUp(props.booth, {
    characterName: n,
    world: w,
    typeId: typeId.value,
    slotStart: timeslot.value && !joinWaitlist.value ? slotStart.value : undefined,
    waitlist: timeslot.value && joinWaitlist.value,
    turnstileToken: turnstileToken.value,
  })
  // The token is single-use, either way.
  turnstileToken.value = ''
  turnstile.value?.reset()
  if (made) {
    joinWaitlist.value = false
    emit('signed-up', made, n, w)
  }
}
</script>

<template>
  <article :id="`gpose-booth-${booth.id}`" class="gpose-booth-panel card card--padded">
    <component :is="`h${headingLevel}`" class="gpose-booth-panel-title">
      <font-awesome-icon :icon="['fad', 'camera-retro']" /> {{ booth.title }}
    </component>
    <p v-if="booth.stallName" class="text-sm text-muted m-0">
      <font-awesome-icon :icon="['fad', 'store']" /> {{ booth.stallName }}
    </p>
    <p class="text-sm text-muted m-0">
      <font-awesome-icon :icon="['fad', 'camera-retro']" /> Gposes by {{ booth.gposerName }}
    </p>
    <KitAlert v-if="booth.gposerAway && !closed" tone="info" live
      ><template #icon><font-awesome-icon :icon="['fas', 'moon']" /></template>

      Gposes are currently on hold while {{ booth.gposerName }} is temporarily busy with other work.
      Thank you for your patience!
    </KitAlert>
    <MarkdownText v-if="booth.description" class="game-details" :source="booth.description" />

    <ul class="gpose-booth-panel-types">
      <li v-for="t in booth.types" :key="t.typeId">{{ typeLabel(t) }}</li>
    </ul>
    <p v-if="!closed && booth.takingSignups" class="text-sm text-muted m-0">
      <template v-if="!timeslot">
        {{ booth.placesLeft }} of {{ booth.maxSignups }}
        {{ booth.maxSignups === 1 ? 'place' : 'places' }} left
      </template>
      <template v-else>Book a time below</template>
      <template v-if="booth.maxWaitlist > 0">
        - {{ booth.waitlistLeft }} left on the waitlist
      </template>
      <template v-if="booth.availableTo">
        - sign-ups open until {{ formatGposeTime(booth.availableTo) }}
      </template>
    </p>

    <!-- Where the visitor stands. -->
    <section v-if="signups.length" aria-label="Your sign-ups">
      <component :is="sectionHeading" class="section-heading">Your sign-ups</component>
      <ul class="list-rows">
        <li v-for="s in signups" :key="s.id" class="gpose-booth-panel-mine">
          <span>
            <strong>{{ s.typeName }}</strong>
            <template v-if="s.price"> - {{ gposePriceLabel(s.price) }}</template>
          </span>
          <StatusText :tone="STATUS_TONE[s.status]">{{ gposeStanding(s) }}</StatusText>
          <StatusText v-if="s.price && s.paid" tone="success">Paid</StatusText>
          <StatusText
            v-if="s.status === 'waiting' && s.calledAt"
            tone="warning"
            :icon="['fas', 'bell']"
          >
            Called up
          </StatusText>
          <figure v-if="s.photoUrl" class="captioned-figure gpose-booth-panel-photo">
            <figcaption>Your gpose is ready</figcaption>
            <a :href="s.photoUrl" target="_blank" rel="noopener">
              <img :src="s.photoUrl" :alt="`Your ${s.typeName} gpose from ${booth.title}`" />
            </a>
            <p class="text-sm text-muted m-0">
              Save it by {{ formatGposeTime(s.photoExpiresAt) }}: it's deleted after that.
            </p>
            <div class="form-actions">
              <KitButton variant="primary" size="small" :href="s.photoUrl" download>
                <template #icon><font-awesome-icon :icon="['fas', 'download']" /></template>
                Download
              </KitButton>
            </div>
          </figure>
        </li>
      </ul>
    </section>

    <!-- What the booth's gposes look like, ahead of the form they help decide. Each
         opens at full size in a new tab. -->
    <section v-if="booth.examples.length" aria-label="Example gposes">
      <component :is="sectionHeading" class="section-heading">Example gposes</component>
      <ul class="thumb-grid">
        <li v-for="(e, i) in booth.examples" :key="e" class="thumb-grid-item">
          <a :href="assetUrl(e)" target="_blank" rel="noopener">
            <img
              :src="assetUrl(e)"
              :alt="`Example gpose ${i + 1} from ${booth.title} (opens full size in a new tab)`"
              loading="lazy"
              decoding="async"
            />
          </a>
        </li>
      </ul>
    </section>

    <!-- Signing up. -->
    <p v-if="closed" class="text-sm text-muted m-0">This booth is closed.</p>
    <p v-else-if="!booth.takingSignups" class="text-sm text-muted m-0">
      This booth is no longer taking sign-ups.
    </p>
    <p v-else-if="atLimit" class="text-sm text-muted m-0">
      You have {{ waiting === 1 ? 'a sign-up' : `${waiting} sign-ups` }} waiting here, the most this
      booth allows at once.
    </p>
    <p v-else-if="!open" class="text-sm text-muted m-0">This booth is full right now.</p>
    <form v-else class="festival-dash-form" @submit.prevent="submit">
      <FormSection title="Sign Up" :level="sectionLevel">
        <p v-if="knownVisitor" class="text-sm m-0">
          Signing up as <strong>{{ visitorName }} @ {{ visitorWorld }}</strong>
        </p>
        <template v-else>
          <KitFormField v-slot="field" label="Character Name">
            <KitTextField v-bind="field" v-model="name" autocomplete="off" />
          </KitFormField>
          <WorldPicker v-model="world" />
        </template>
        <KitFormField v-slot="field" label="Type of gpose">
          <KitSelect
            v-bind="field"
            v-model="typeId"
            :options="booth.types.map((t) => ({ value: t.typeId, label: typeLabel(t) }))"
          />
        </KitFormField>
        <template v-if="timeslot">
          <KitFormField v-if="!joinWaitlist" v-slot="field" label="Time">
            <KitSelect
              v-bind="field"
              v-model="slotStart"
              :disabled="!starts.length"
              :placeholder="starts.length ? 'Pick a time' : 'No times left for this type'"
              :options="starts.map((at) => ({ value: at, label: formatGposeTime(at) }))"
            />
          </KitFormField>
          <KitCheckbox v-if="hasWaitlist" v-model="joinWaitlist">
            Join the waitlist instead, for a slot someone misses
          </KitCheckbox>
        </template>
        <p v-else-if="booth.placesLeft === 0" class="text-sm m-0">
          The places are taken: you'll join the waitlist.
        </p>
        <KitTurnstileWidget
          v-if="turnstileSiteKey"
          ref="turnstile"
          v-model="turnstileToken"
          :site-key="turnstileSiteKey"
        />
        <div class="form-actions">
          <KitButton
            type="submit"
            variant="success"
            :loading="store.signingUp"
            :disabled="!ready || store.signingUp"
          >
            Sign Up
          </KitButton>
        </div>
      </FormSection>
    </form>
  </article>
</template>
