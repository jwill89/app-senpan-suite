/**
 * Whether the lists staff put in order by hand show arrow buttons beside each row's handle.
 * One choice for every such list, kept in this browser: off until someone asks for them, since
 * a row can be dragged, and on for whoever would rather press than drag.
 */
import { ref, watch, type Ref } from 'vue'

export const ORDER_ARROWS_KEY = 'admin_order_arrows'

function read(): boolean {
  try {
    return localStorage.getItem(ORDER_ARROWS_KEY) === '1'
  } catch {
    return false
  }
}

const arrows = ref(read())

watch(
  arrows,
  (on) => {
    try {
      localStorage.setItem(ORDER_ARROWS_KEY, on ? '1' : '0')
    } catch {
      // Blocked or full: the choice holds for this visit only.
    }
  },
  { flush: 'sync' },
)

export function useOrderArrows(): Ref<boolean> {
  return arrows
}
