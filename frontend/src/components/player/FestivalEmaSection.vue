<script setup lang="ts">
/**
 * A plaque board as a visitor sees it, on the festival dashboard and on the board's
 * own page: the three ways to write a plaque, the day that's taking them, and the
 * visitor's own plaques. Plaques and requests go through the board's festival; the
 * page holding the section reads the board again when it says one was sent (`sent`),
 * or that the board it showed was out of date (`stale`).
 *
 * 1. Do it yourself - download the template, decorate it anywhere, post it in
 *    Discord. Nothing is recorded, so it isn't counted against the day.
 * 2. Design it here - the on-site designer (loaded only when opened), then a
 *    confirm step with the bot check. Staff approve it, and the app posts it.
 * 3. Ask the artist - a description, saved to the artist's queue.
 *
 * Options 2 and 3 share the one-plaque-per-day rule, which the server enforces;
 * the section mirrors it so nobody designs a plaque they can't send. Option 3 can
 * also close for the day when the artist's request limit is reached, and pauses
 * while staff mark the artist away, saying they'll be back later.
 */
import { computed, defineAsyncComponent, ref, useTemplateRef } from 'vue'
import {
  KitAlert,
  KitButton,
  KitDialog,
  KitTextarea,
  KitTurnstileWidget,
  type KitBadgeTone,
} from '@jwill89/shared-components-vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import type { FestivalEma } from '@/api/client'
import { ApiError } from '@/lib/api'
import { assetUrl } from '@/lib/assets'
import { askEmaArtist, googleFontFamilies, sendEmaPlaque } from '@/lib/ema'
import { formatEventRange } from '@/lib/festivalmap'
import { useUiStore } from '@/stores/ui'

const props = withDefaults(
  defineProps<{
    ema: FestivalEma
    /** Cloudflare Turnstile site key ('' = the check is off). */
    turnstileSiteKey: string
    /** Who the visitor said they are, at the top of the page; '' until they say. */
    visitorName: string
    visitorWorld: string
    /** The level of each option's heading: 3 under the dashboard's section, 3 on the board's own page. */
    headingLevel?: 2 | 3
  }>(),
  { headingLevel: 3 },
)

const emit = defineEmits<{
  /** A plaque or a request was sent: read the board again. */
  sent: []
  /** The server refused one as out of date (a 409): read the board again to show why. */
  stale: []
}>()

const ui = useUiStore()
/** Whether a plaque or a request is on its way. */
const busy = ref(false)

// The designer pulls in its canvas library, so it loads only when someone opens it.
const EmaDesigner = defineAsyncComponent(() => import('@/components/player/ema/EmaDesigner.vue'))

/**
 * Status wording for the visitor's own plaques. A plaque staff turned down isn't
 * listed: "not approved" read as "not approved yet", so the warning bar says it.
 */
const STATUS: Record<string, { text: string; tone: KitBadgeTone }> = {
  pending: { text: 'Waiting for staff', tone: 'warning' },
  posting: { text: 'Being posted', tone: 'warning' },
  posted: { text: 'Posted to Discord', tone: 'success' },
  requested: { text: 'With the artist', tone: 'info' },
  complete: { text: 'The artist finished it', tone: 'success' },
}

const listedPlaques = computed(() => props.ema.plaques.filter((p) => p.status !== 'rejected'))

const currentWindow = computed(
  () => props.ema.windows.find((w) => w.id === props.ema.currentWindowId) ?? null,
)
/**
 * Whether staff turned down the visitor's plaque for the day open now and nothing has
 * taken its place, so they may design another. A day already over has nothing left to
 * do about it, so its plaque just leaves the list.
 */
const rejectedToday = computed(
  () =>
    !props.ema.hasPlaqueThisWindow &&
    props.ema.currentWindowId != null &&
    props.ema.plaques.some(
      (p) => p.status === 'rejected' && p.windowId === props.ema.currentWindowId,
    ),
)
/** The next window to open, when none is open now. */
const nextWindow = computed(() =>
  currentWindow.value
    ? null
    : (props.ema.windows.find((w) => Date.parse(w.startAt) > Date.now()) ?? null),
)
/** Whether the visitor may send a design or a request right now. */
const canSend = computed(
  () => !!currentWindow.value && !!props.visitorName && !props.ema.hasPlaqueThisWindow,
)
/**
 * Requests the artist still takes today, or null when today has no limit. At 0 the
 * request option closes for the day; the server holds the same line.
 */
const artistLeft = computed(() =>
  currentWindow.value && currentWindow.value.artistLimit > 0
    ? currentWindow.value.artistLeft
    : null,
)
const artistFull = computed(() => artistLeft.value === 0)
/** Whether the visitor may ask the artist right now: not while the artist is away. */
const canAsk = computed(() => canSend.value && !artistFull.value && !props.ema.artistAway)

// -- Design on the site -----------------------------------------------------------

const designerOpen = ref(false)
/**
 * The finished design, waiting for the bot check and "Send". The confirm step is
 * shown over the designer inside the same modal, with the designer hidden but still
 * mounted, so "Back to Editing" returns to the plaque as it was.
 */
const design = ref<Blob | null>(null)
const designPreview = ref('')
const designToken = ref('')
const designWidget = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('designWidget')
/** The designer's Google Fonts, read when it first opens. */
const fonts = ref<string[]>([])

function openDesigner(): void {
  void googleFontFamilies().then((families) => (fonts.value = families))
  designerOpen.value = true
}

/** The designer finished: show what will be sent before sending it. */
function onDesigned(png: Blob): void {
  design.value = png
  const reader = new FileReader()
  // A data: URL, not a blob: one - the site's Content-Security-Policy allows the
  // former for images and not the latter.
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      designPreview.value = reader.result
    }
  }
  reader.readAsDataURL(png)
}

/** Back from the confirm step to the designer, the plaque as it was. */
function backToEditing(): void {
  design.value = null
  designPreview.value = ''
  designToken.value = ''
}

function closeDesigner(): void {
  backToEditing()
  designerOpen.value = false
}

/** The designer's own "anything to lose?" check, exposed for closing from outside it. */
const designer = useTemplateRef<{ confirmDiscard: () => Promise<boolean> }>('designer')

/**
 * Escape, the Close button or the backdrop closes the dialog from outside the designer, so it asks
 * the designer first: the plaque lives only there, and it knows whether anything
 * would be lost (nothing added, or already downloaded, closes without a question).
 */
async function onModalClose(): Promise<void> {
  if (!designer.value || (await designer.value.confirmDiscard())) {
    closeDesigner()
  }
}

/**
 * Sends one plaque or request, saying how it went: on success the page reads the
 * board again, and a 409 (a plaque already hung today, the artist's day full or the
 * artist away) has it read again to show why.
 */
async function send(go: () => Promise<unknown>, done: string): Promise<boolean> {
  if (busy.value || !props.visitorName) {
    return false
  }
  busy.value = true
  try {
    await go()
    ui.notify(done, 'success')
    emit('sent')
    return true
  } catch (e) {
    ui.notify((e as Error).message, 'error')
    if (e instanceof ApiError && e.status === 409) {
      emit('stale')
    }
    return false
  } finally {
    busy.value = false
  }
}

async function sendDesign(): Promise<void> {
  const png = design.value
  if (!png) {
    return
  }
  const sent = await send(
    () => sendEmaPlaque(props.ema, png, props.visitorName, props.visitorWorld, designToken.value),
    'Sent! Staff will look it over and post it for you.',
  )
  if (sent) {
    closeDesigner()
    return
  }
  designToken.value = ''
  designWidget.value?.reset()
}

// -- Ask the artist ---------------------------------------------------------------

const requestText = ref('')
const requestToken = ref('')
const requestWidget = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('requestWidget')

async function sendRequest(): Promise<void> {
  const sent = await send(
    () =>
      askEmaArtist(
        props.ema,
        props.visitorName,
        props.visitorWorld,
        requestText.value,
        requestToken.value,
      ),
    `Sent to ${props.ema.artistName}!`,
  )
  if (sent) {
    requestText.value = ''
    requestToken.value = ''
    return
  }
  requestToken.value = ''
  requestWidget.value?.reset()
}
</script>

<template>
  <div class="festival-ema">
    <!-- Which day is taking plaques -->
    <p v-if="currentWindow" class="festival-ema-day">
      <font-awesome-icon :icon="['fad', 'calendar-days']" />
      Plaques for <strong>{{ currentWindow.label }}</strong> are being taken now -
      {{ formatEventRange(currentWindow.startAt, currentWindow.endAt) }}
    </p>
    <p v-else-if="nextWindow" class="festival-ema-day">
      <font-awesome-icon :icon="['fad', 'calendar-days']" />
      The next plaque day is <strong>{{ nextWindow.label }}</strong>,
      {{ formatEventRange(nextWindow.startAt, nextWindow.endAt) }}
    </p>
    <p v-else class="festival-ema-day text-muted">The plaque days for this festival are over.</p>

    <!-- The visitor's own plaques -->
    <ul v-if="listedPlaques.length" class="list-stack mb-16">
      <li v-for="p in listedPlaques" :key="p.id" class="festival-ema-mine">
        <img v-if="p.image" :src="assetUrl(p.image)" class="festival-ema-thumb" alt="" />
        <span>
          <strong>{{ p.windowLabel }}</strong> -
          {{ p.kind === 'site' ? 'designed here' : `asked of ${ema.artistName}` }}
        </span>
        <StatusText :tone="STATUS[p.status]?.tone">
          {{ STATUS[p.status]?.text ?? p.status }}
        </StatusText>
      </li>
    </ul>

    <KitAlert
      v-if="ema.hasPlaqueThisWindow"
      tone="success"
      :title="`You've hung your plaque for ${currentWindow?.label ?? 'today'}`"
    >
      <template #icon><font-awesome-icon :icon="['fad', 'torii-gate']" /></template>
      You can write another on the next plaque day.
    </KitAlert>
    <KitAlert v-else-if="rejectedToday" tone="warning" live>
      Your plaque was not approved by staff. Please design another one.
    </KitAlert>
    <KitAlert v-else-if="currentWindow && !visitorName" tone="info">
      Please enter your name at the top of the page to send a plaque.
    </KitAlert>

    <div class="festival-ema-options">
      <!-- 1. Do it yourself -->
      <section
        v-if="ema.allowSelf && ema.templateImage"
        class="card card--padded festival-ema-option"
      >
        <component :is="`h${headingLevel}`" class="festival-ema-option-title">
          <font-awesome-icon :icon="['fas', 'download']" /> Design It Yourself
        </component>
        <img
          :src="assetUrl(ema.templateImage)"
          class="festival-ema-template"
          alt="The blank plaque"
        />
        <MarkdownText v-if="ema.instructions" :source="ema.instructions" />
        <p v-else class="text-sm m-0">
          Save the blank plaque, decorate it in any image editor, and post it in the festival's
          Discord.
        </p>
        <div class="form-actions">
          <KitButton variant="primary" size="small" :href="assetUrl(ema.templateImage)" download>
            <template #icon><font-awesome-icon :icon="['fas', 'download']" /></template> Save the
            Template
          </KitButton>
          <KitButton
            v-if="ema.discordLink"
            size="small"
            :href="ema.discordLink"
            target="_blank"
            rel="noopener noreferrer"
          >
            <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template> Post It in
            Discord
          </KitButton>
        </div>
      </section>

      <!-- 2. Design it here -->
      <section
        v-if="ema.allowSite && ema.templateImage"
        class="card card--padded festival-ema-option"
      >
        <component :is="`h${headingLevel}`" class="festival-ema-option-title">
          <font-awesome-icon :icon="['fad', 'palette']" /> Design It Here
        </component>
        <p class="text-sm m-0">
          Add pictures and words to the plaque right here - no image editor needed. Staff look it
          over, then post it to Discord with your name.
        </p>
        <div class="form-actions">
          <KitButton variant="primary" size="small" :disabled="!canSend" @click="openDesigner">
            <template #icon><font-awesome-icon :icon="['fad', 'palette']" /></template> Open the
            Designer
          </KitButton>
        </div>
      </section>

      <!-- 3. Ask the artist -->
      <section v-if="ema.allowArtist" class="card card--padded festival-ema-option">
        <component :is="`h${headingLevel}`" class="festival-ema-option-title">
          <font-awesome-icon :icon="['fad', 'torii-gate']" /> Ask {{ ema.artistName }}
        </component>
        <p class="text-sm m-0">
          Describe the plaque you'd like and {{ ema.artistName }} will make it and post it for you.
        </p>
        <KitAlert v-if="ema.artistAway" tone="info" live
          ><template #icon><font-awesome-icon :icon="['fas', 'moon']" /></template>

          {{ ema.artistName }} has stepped away for now and will be back to take requests later.
          Please check back in a little while!
        </KitAlert>
        <KitAlert v-else-if="currentWindow && artistFull" tone="warning" live>
          {{ ema.artistName }}'s requests for {{ currentWindow.label }} are full.
        </KitAlert>
        <p v-else-if="currentWindow && artistLeft !== null" class="text-sm text-muted m-0">
          {{ artistLeft }} {{ artistLeft === 1 ? 'request' : 'requests' }} left for
          {{ currentWindow.label }}.
        </p>
        <form class="festival-dash-form" @submit.prevent="sendRequest">
          <KitTextarea
            v-model="requestText"
            :rows="4"
            :limit="2000"
            :placeholder="`What should ${ema.artistName} draw and write?`"
            :aria-label="`Your request for ${ema.artistName}`"
            :disabled="!canAsk"
          />
          <KitTurnstileWidget
            v-if="turnstileSiteKey && canAsk"
            ref="requestWidget"
            v-model="requestToken"
            :site-key="turnstileSiteKey"
          />
          <div class="form-actions">
            <KitButton
              type="submit"
              variant="success"
              size="small"
              :disabled="
                !canAsk || busy || !requestText.trim() || (!!turnstileSiteKey && !requestToken)
              "
            >
              Send to {{ ema.artistName }}
            </KitButton>
          </div>
        </form>
      </section>
    </div>

    <!-- The designer, full screen. The confirm step replaces it on screen without
         unmounting it, so going back to edit keeps the plaque as it was. -->
    <KitDialog
      v-if="designerOpen"
      open
      width="widest"
      :title="design ? 'Send This Plaque?' : 'Plaque Designer'"
      @update:open="onModalClose"
    >
      <EmaDesigner
        v-show="!design"
        ref="designer"
        :template-src="assetUrl(ema.templateImage)"
        :fonts="fonts"
        :busy="busy"
        @done="onDesigned"
        @cancel="closeDesigner"
      />
      <div v-if="design" class="festival-ema-confirm">
        <img
          v-if="designPreview"
          :src="designPreview"
          class="festival-ema-template"
          alt="Your plaque"
        />
        <p class="text-sm m-0">
          It goes to staff first. Once they approve it, it's posted to the festival's Discord as
          <strong>{{ visitorName }} @ {{ visitorWorld }}</strong> for
          {{ currentWindow?.label ?? 'today' }}.
        </p>
        <KitTurnstileWidget
          v-if="turnstileSiteKey"
          ref="designWidget"
          v-model="designToken"
          :site-key="turnstileSiteKey"
        />
        <div class="form-actions">
          <KitButton
            variant="success"
            :loading="busy"
            :disabled="!canSend || busy || (!!turnstileSiteKey && !designToken)"
            @click="sendDesign"
          >
            Send for Posting
          </KitButton>
          <KitButton @click="backToEditing">Back to Editing</KitButton>
        </div>
      </div>
    </KitDialog>
  </div>
</template>
