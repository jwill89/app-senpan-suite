<script setup lang="ts">
/**
 * The site's list of gpose types (Solo, Couple, Group...), which every booth picks from: a
 * form that adds one, then the list, each renamed in its row. A type a booth offers can't
 * be deleted.
 */
import { onMounted, ref } from 'vue'
import {
  KitButton,
  KitDataTable,
  KitFormField,
  KitIconButton,
  KitTextField,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import { useGposeStore } from '@/stores/gpose'
import type { GposeType } from '@/api/client'
import { ACTIONS } from '@/lib/tables'

const gpose = useGposeStore()
onMounted(() => gpose.loadTypes())

const NAME_LENGTH = 60

const columns: KitColumn<GposeType>[] = [
  { key: 'name', label: 'Type', rowHeader: true, sortable: true },
  { key: 'boothCount', label: 'Booths Offering It', sortable: true, align: 'end' },
  ACTIONS,
]

const newName = ref('')
/** The type being renamed, and the name typed so far. */
const renamingId = ref<number | null>(null)
const renameTo = ref('')

async function add(): Promise<void> {
  if (await gpose.createType(newName.value)) {
    newName.value = ''
  }
}
function startRename(t: GposeType): void {
  renamingId.value = t.id
  renameTo.value = t.name
}
async function saveRename(): Promise<void> {
  if (renamingId.value !== null && (await gpose.renameType(renamingId.value, renameTo.value))) {
    renamingId.value = null
  }
}
</script>

<template>
  <form class="subpanel form-stack mb-16" @submit.prevent="add">
    <h3 class="section-heading"><font-awesome-icon :icon="['fad', 'plus']" /> Add Type</h3>
    <KitFormField v-slot="field" label="Name" hint="Each booth sets its own price for it.">
      <KitTextField
        v-bind="field"
        v-model="newName"
        :maxlength="NAME_LENGTH"
        placeholder="Solo, Couple, Group..."
        autocomplete="off"
      />
    </KitFormField>
    <div>
      <KitButton type="submit" variant="success">
        <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
        Add Type
      </KitButton>
    </div>
  </form>

  <p v-if="gpose.types.some((t) => t.boothCount)" class="text-muted text-sm mb-12">
    A type can be deleted once no booth offers it.
  </p>
  <KitDataTable
    :rows="gpose.types"
    :columns="columns"
    row-key="id"
    label="Gpose types"
    stack-below="28rem"
    :loading="gpose.typesLoading && !gpose.types.length"
    empty-title="No gpose types yet"
  >
    <template #cell-name="{ row }">
      <KitTextField
        v-if="renamingId === row.id"
        v-model="renameTo"
        :aria-label="`New name for ${row.name}`"
        :maxlength="NAME_LENGTH"
        autocomplete="off"
        @keyup.enter="saveRename"
        @keyup.esc="renamingId = null"
      />
      <template v-else>{{ row.name }}</template>
    </template>
    <template #cell-actions="{ row }">
      <div class="record-buttons">
        <template v-if="renamingId === row.id">
          <KitButton size="small" variant="success" @click="saveRename">Save</KitButton>
          <KitButton size="small" @click="renamingId = null">Cancel</KitButton>
        </template>
        <template v-else>
          <KitIconButton
            variant="success"
            size="small"
            :label="`Rename ${row.name}`"
            @click="startRename(row)"
          >
            <font-awesome-icon :icon="['fas', 'pen-to-square']" />
          </KitIconButton>
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Delete ${row.name}`"
            :disabled="row.boothCount > 0"
            @click="gpose.deleteType(row)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </template>
      </div>
    </template>
  </KitDataTable>
</template>
