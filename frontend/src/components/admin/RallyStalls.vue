<script setup lang="ts">
/**
 * The stalls on a rally's card, each with the switch that pauses it: a paused stall's stamp
 * can't be collected until it is opened again. The rally's page and the list's Stalls dialog
 * both draw it. A closed rally's stalls are only listed.
 */
import { computed } from 'vue'
import { KitDataTable, KitSwitch, type KitColumn } from '@jwill89/shared-components-vue'
import { stallName, stampTypeShort } from '@/lib/stampcard'
import type { StampRallyStamp } from '@/api/client'

const props = defineProps<{ stamps: StampRallyStamp[]; loading?: boolean; closed?: boolean }>()
const emit = defineEmits<{ pause: [stamp: StampRallyStamp, paused: boolean] }>()

function nameOf(stamp: StampRallyStamp): string {
  return stallName(stamp.stallName, stamp.affiliateName)
}

const NAMES: KitColumn<StampRallyStamp>[] = [
  { key: 'stallName', label: 'Stall', rowHeader: true, sortable: true, text: nameOf },
  {
    key: 'stampType',
    label: 'Type',
    sortable: true,
    text: (stamp) => stampTypeShort(stamp.stampType),
  },
  { key: 'password', label: 'Password', text: (stamp) => stamp.password || '-' },
]
const STATE: KitColumn<StampRallyStamp> = {
  key: 'paused',
  label: 'Stamping',
  sortable: true,
  text: (stamp) => (stamp.paused ? 'Paused' : 'Open'),
}
const columns = computed(() => (props.closed ? NAMES : [...NAMES, STATE]))
</script>

<template>
  <KitDataTable
    :rows="stamps"
    :columns="columns"
    row-key="id"
    label="Stalls"
    stack-below="24rem"
    :loading="loading"
    empty-title="No stamps on this card yet"
  >
    <template #cell-paused="{ row }">
      <KitSwitch
        :model-value="!row.paused"
        on-label="Open"
        off-label="Paused"
        :aria-label="`${nameOf(row)} is open`"
        @update:model-value="emit('pause', row, !$event)"
      />
    </template>
  </KitDataTable>
</template>
