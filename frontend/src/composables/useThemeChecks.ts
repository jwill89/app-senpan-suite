/**
 * The contrast check run over every saved theme, for the Themes list.
 *
 * The list holds names alone, so each theme is read in turn, a few at once, and measured as
 * the editor measures the one that is open (`lib/wcag.ts`). A theme saved after that is
 * measured again on its own (`recheck`).
 */
import { ref, shallowReactive } from 'vue'
import { api, unwrap } from '@/api/client'
import { withDefaults } from '@/lib/theme-tokens'
import { auditTheme, type WcagReport } from '@/lib/wcag'
import { useUiStore } from '@/stores/ui'

/** How a theme did, as the list says it. */
export interface ThemeCheck {
  words: string
  tone: 'success' | 'warning' | 'error'
}

/** How many themes are read at once. */
const AT_ONCE = 4

/** A report in a few words: "AAA", "3 short of AAA" or "2 below AA". */
export function checkOf({ level, warnings, errors }: WcagReport): ThemeCheck {
  if (level === 'fail') {
    return { words: `${errors.length} below AA`, tone: 'error' }
  }
  return level === 'AA'
    ? { words: `${warnings.length} short of AAA`, tone: 'warning' }
    : { words: 'AAA', tone: 'success' }
}

export function useThemeChecks() {
  const ui = useUiStore()
  const checks = shallowReactive(new Map<number, ThemeCheck>())
  const checking = ref(false)

  /** Reads and measures every theme of `ids`; one that can't be read ends the check. */
  async function checkAll(ids: readonly number[]): Promise<void> {
    checking.value = true
    checks.clear()
    const left = [...ids]
    const work = async () => {
      for (let id = left.shift(); id !== undefined; id = left.shift()) {
        const { tokens } = await unwrap(api.GET('/styles/{id}', { params: { path: { id } } }))
        checks.set(id, checkOf(auditTheme(withDefaults(tokens))))
      }
    }
    try {
      await Promise.all(Array.from({ length: AT_ONCE }, work))
    } catch (e) {
      left.length = 0
      ui.notify((e as Error).message, 'error')
    } finally {
      checking.value = false
    }
  }

  /** Measures a theme again once it is saved, where the list shows how it did before. */
  function recheck(id: number, tokens: Record<string, string>): void {
    if (checks.has(id)) {
      checks.set(id, checkOf(auditTheme(withDefaults(tokens))))
    }
  }

  return { checks, checking, checkAll, recheck }
}
