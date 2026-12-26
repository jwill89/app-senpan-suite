/**
 * Keeps the component kit's worked-out colors (`lib/kitTheme.ts`) in step with the theme:
 * worked out when a page that draws with the kit opens, and again each time a theme is
 * applied while it is open.
 */
import { onBeforeUnmount, onMounted } from 'vue'
import { applyKitTheme } from '@/lib/kitTheme'
import { onThemeApplied } from '@/lib/theme'

export function useKitTheme(): void {
  let stop: (() => void) | undefined
  onMounted(() => {
    applyKitTheme()
    stop = onThemeApplied(applyKitTheme)
  })
  onBeforeUnmount(() => stop?.())
}
