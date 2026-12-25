/**
 * The history of who changed accounts, permissions and settings (admin only), a page
 * at a time, newest first. The server writes an entry with each change and tells the
 * live stream, which has the open page read again (stores/admin.ts).
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, unwrap, type HistoryEntry } from '@/api/client'
import { useUiStore } from '@/stores/ui'

const PER_PAGE = 50

export const useHistoryStore = defineStore('history', () => {
  const ui = useUiStore()

  const entries = ref<HistoryEntry[]>([])
  const total = ref(0)
  const page = ref(1)
  const loading = ref(false)
  const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PER_PAGE)))

  /** Reads page `wanted`, or the open one again. */
  async function load(wanted = page.value): Promise<void> {
    loading.value = true
    try {
      const data = await unwrap(
        api.GET('/history', { params: { query: { page: wanted, perPage: PER_PAGE } } }),
      )
      entries.value = data.entries
      total.value = data.total
      page.value = data.page
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      loading.value = false
    }
  }

  return { entries, total, page, totalPages, loading, load }
})
