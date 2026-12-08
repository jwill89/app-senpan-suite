<script setup lang="ts">
/**
 * The MCDF Library's connection to the owner's OneDrive, at the top of its page: whether
 * it stands, who made it and when, what it may do, the drive's free space and the daily
 * check's last outcome, and the room the library takes. An owner signed in by a session
 * connects and disconnects here; everyone else sees how it stands.
 */
import { computed } from 'vue'
import { formatServerTimestamp } from '@/lib/datetime'
import { formatSize } from '@/lib/format'
import { useMcdfStore } from '@/stores/mcdf'

const mcdf = useMcdfStore()

const o = computed(() => mcdf.oneDrive)

/** Why nothing can reach OneDrive, in words; '' when it can. */
const why = computed(() => {
  const s = o.value
  if (!s || mcdf.available) {
    return ''
  }
  const nothing = 'nothing can be uploaded, downloaded or deleted'
  if (!s.configured) {
    return `The server lacks the Microsoft app (APPSUITE_ONEDRIVE_CLIENT_ID and APPSUITE_ONEDRIVE_CLIENT_SECRET in its env file), so ${nothing}.`
  }
  if (!s.sealKey) {
    return `The server lacks its seal key (APPSUITE_SEAL_KEY), which the sign-in is kept under, so ${nothing}.`
  }
  return s.canConnect
    ? `OneDrive isn't connected, so ${nothing}. Connect it with the Microsoft account the library lives in.`
    : `OneDrive isn't connected, so ${nothing} until an owner connects it.`
})

const canConnect = computed(() => !!o.value?.canConnect && o.value.configured && o.value.sealKey)

const used = computed(() => {
  const lib = mcdf.library
  return lib ? `${formatSize(lib.usedBytes)} of ${formatSize(lib.limitBytes)} used` : ''
})
</script>

<template>
  <div v-if="o" class="subpanel mb-16">
    <h4 class="section-heading">
      <font-awesome-icon :icon="['fad', 'cloud-arrow-up']" /> OneDrive
    </h4>

    <p v-if="why" class="form-alert form-alert-warning">
      <font-awesome-icon :icon="['fas', 'triangle-exclamation']" class="form-alert-icon" />
      <span>{{ why }}</span>
    </p>
    <p v-if="o.error" class="form-alert form-alert-danger">
      <font-awesome-icon :icon="['fas', 'circle-exclamation']" class="form-alert-icon" />
      <span>{{ o.error }}</span>
    </p>

    <ul class="stack mb-12">
      <li class="stack-row">
        <span class="stack-label">Connection</span>
        <template v-if="o.connected">
          Connected{{ o.connectedBy ? ` by ${o.connectedBy}` : ''
          }}{{ o.connectedAt ? `, ${formatServerTimestamp(o.connectedAt)}` : '' }}
        </template>
        <template v-else>Not connected</template>
      </li>
      <li v-if="o.connected" class="stack-row">
        <span class="stack-label">Access</span>
        {{
          o.fullAccess
            ? 'Full: a delete is for good, and each folder gets a view-only link'
            : 'Its own folder only: a delete goes to the recycle bin, and no folder gets a view-only link'
        }}
      </li>
      <li v-if="o.connected" class="stack-row">
        <span class="stack-label">Free in OneDrive</span>
        {{ o.freeBytes === null ? 'Not known' : formatSize(o.freeBytes) }}
      </li>
      <li v-if="o.connected" class="stack-row">
        <span class="stack-label">Last checked</span>
        {{ o.checkedAt ? formatServerTimestamp(o.checkedAt) : 'Not yet' }}
      </li>
      <li class="stack-row">
        <span class="stack-label">Library</span>
        {{ used }}
      </li>
    </ul>

    <div v-if="canConnect" class="flex-toolbar flex-toolbar--tight">
      <!-- Connecting again replaces a sign-in the last check found wrong. -->
      <button
        v-if="!o.connected || o.error"
        type="button"
        class="btn-action btn-sm"
        @click="mcdf.connect()"
      >
        <font-awesome-icon :icon="['fas', 'link']" />
        {{ o.connected ? 'Connect Again' : 'Connect' }}
      </button>
      <button
        v-if="o.connected"
        type="button"
        class="btn-caution btn-sm"
        @click="mcdf.disconnect()"
      >
        <font-awesome-icon :icon="['fas', 'link-slash']" /> Disconnect
      </button>
    </div>
  </div>
</template>
