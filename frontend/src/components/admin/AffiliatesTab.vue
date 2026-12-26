<script setup lang="ts">
/**
 * Admin Affiliates manager (Senpan Tea House -> Affiliates). Three screens:
 *
 *   - list: a drag-orderable list of affiliates (logo/screenshot + name + owners
 *     + location) with per-row actions - post to Discord, edit, delete - plus a
 *     search box. Reordering persists like the Tea Rooms / Announcements lists.
 *   - form: the create/edit form (AffiliateFormTab), a Back sub-page.
 *   - webhook: set the single shared Discord webhook every affiliate posts to.
 *
 * All state + actions come from the affiliates store.
 */
import { ref } from 'vue'
import { KitButton, KitIconButton } from '@jwill89/shared-components-vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import ListRow from '@/components/common/ui/ListRow.vue'
import OrderedList from '@/components/common/ui/OrderedList.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import AffiliateFormTab from './AffiliateFormTab.vue'
import WebhookForm from './WebhookForm.vue'
import { useAffiliatesStore } from '@/stores/affiliates'
import { assetUrl } from '@/lib/assets'
import type { Affiliate } from '@/api/client'

const store = useAffiliatesStore()

type Screen = 'list' | 'form' | 'webhook'
const screen = ref<Screen>('list')

/** The image to show on a row: the logo if set, otherwise the establishment screenshot. */
function rowImage(a: Affiliate): string {
  return a.logo || a.screenshot
}

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  store.newAffiliateForm()
  screen.value = 'form'
}
function openEdit(a: Affiliate): void {
  store.editAffiliateForm(a)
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
    <AffiliateFormTab v-if="screen === 'form'" @saved="onFormDone" @cancel="onFormDone" />

    <!-- -- Webhook ------------------------------------------------------------- -->
    <WebhookForm
      v-else-if="screen === 'webhook'"
      system="Affiliates"
      note="Every affiliate is posted to this one channel."
      :url="store.webhookUrl"
      :saving="store.savingWebhook"
      @save="submitWebhook"
      @cancel="screen = 'list'"
    />

    <!-- -- List ---------------------------------------------------------------- -->
    <ManagerView v-else title="Affiliates" :icon="['fad', 'handshake']">
      <template #actions>
        <KitButton size="small" @click="openWebhook">
          <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template> Webhook
        </KitButton>
        <KitButton variant="success" size="small" @click="openNew">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Affiliate
        </KitButton>
      </template>

      <template #toolbar>
        <SearchInput v-model="store.search" label="Search affiliates" />
      </template>

      <div v-if="!store.webhookUrl && store.affiliates.length" class="text-muted text-xs mb-12">
        <font-awesome-icon :icon="['fad', 'triangle-exclamation']" /> No Discord webhook set yet -
        add one with the
        <button type="button" class="link-btn" @click="openWebhook">Webhook</button> button to post
        affiliates.
      </div>

      <OrderedList
        v-slot="{ row }"
        v-model="store.affiliates"
        :shown="store.filteredAffiliates"
        noun="affiliates"
        :row-label="(item) => item.name"
        new-label="New Affiliate"
        :loading="store.affiliatesLoading"
        @reorder="store.reorder"
      >
        <ListRow>
          <template #media>
            <span
              class="list-row__swatch"
              :style="{ background: row.embedColor || '#ff3131' }"
              aria-hidden="true"
            ></span>
            <img
              v-if="rowImage(row)"
              :src="assetUrl(rowImage(row))"
              class="media-cover media-cover--wide"
              alt="Affiliate logo"
            />
            <div v-else class="media-cover media-cover--wide media-empty">
              <font-awesome-icon :icon="['fad', 'handshake']" />
            </div>
          </template>

          <h3 class="list-row__title">{{ row.name }}</h3>
          <p v-if="row.subtitle" class="text-sm text-muted list-row__meta">
            {{ row.subtitle }}
          </p>
          <p v-if="row.owners.length" class="text-sm text-muted list-row__meta">
            <font-awesome-icon :icon="['fad', 'user']" /> {{ row.owners.join(', ') }}
          </p>
          <p v-if="row.location" class="text-sm text-muted list-row__meta">
            <font-awesome-icon :icon="['fad', 'location-dot']" /> {{ row.location }}
          </p>
          <p
            v-if="row.discordLink || row.carrdLink || row.hours.length"
            class="list-row__meta status-line"
          >
            <StatusText v-if="row.discordLink" :icon="['fab', 'discord']">Discord</StatusText>
            <StatusText v-if="row.carrdLink" :icon="['fas', 'link']">Carrd</StatusText>
            <StatusText v-if="row.hours.length" :icon="['fad', 'clock']">
              {{ row.hours.length }} open time{{ row.hours.length === 1 ? '' : 's' }}
            </StatusText>
          </p>

          <template #actions>
            <KitButton
              variant="primary"
              size="small"
              :loading="store.postingId === row.id"
              title="Post to Discord now"
              @click="store.postAffiliate(row)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'paper-plane']" /></template> Post
            </KitButton>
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
              @click="store.deleteAffiliate(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </template>
        </ListRow>
      </OrderedList>
    </ManagerView>
  </div>
</template>
