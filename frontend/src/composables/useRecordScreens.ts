import { ref, type Ref } from 'vue'

/**
 * Which screen of a system is showing (docs/admin-ui.md): its list, an item's page, or one
 * of the parts opened from either (the form, the cards, a log). Back from a part goes to
 * whichever it was opened from, and an item's page that has lost its item is the list.
 *
 * `selected` is the store's item whose page is open; leaving for the list lets go of it.
 */
export function useRecordScreens<Part extends string>(selected: Ref<object | null>) {
  type Screen = 'list' | 'detail' | Part
  const screen = ref('list') as Ref<Screen>
  const cameFrom = ref<'list' | 'detail'>('list')

  /** Where the admin is, for a part that opens only once something has loaded. */
  function here(): 'list' | 'detail' {
    return screen.value === 'detail' && selected.value ? 'detail' : 'list'
  }

  /** Opens a part. A copy passes 'list', since the new item isn't the one on the page. */
  function open(part: Part, from: 'list' | 'detail' = here()): void {
    cameFrom.value = from
    screen.value = part
  }

  function toDetail(): void {
    screen.value = 'detail'
  }

  function toList(): void {
    selected.value = null
    screen.value = 'list'
  }

  function back(): void {
    if (cameFrom.value === 'detail' && selected.value) {
      toDetail()
    } else {
      toList()
    }
  }

  return { screen, here, open, toDetail, toList, back }
}
