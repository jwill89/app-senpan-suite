import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

// The player store pulls in the sound lib at import time; stub it so mounting
// doesn't reach for the Web Audio API under jsdom.
vi.mock('@/lib/sound', () => ({ setSoundVolume: vi.fn(), playWinnerChime: vi.fn() }))

import KonamiEgg from '@/components/player/KonamiEgg.vue'
import { usePlayerStore } from '@/stores/player'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

const KONAMI = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
]

/** Fires `keys` as keydown events, from `target` when one is given. */
function press(keys: string[], target: EventTarget = window): void {
  for (const key of keys) {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  }
}

/**
 * The egg on a page: mounted inside an element, since on its own it renders nothing at all
 * until the code is entered (a comment, which the role queries can't read).
 */
function mountEgg(): VueWrapper {
  return mount({ components: { KonamiEgg }, template: '<div><KonamiEgg /></div>' })
}

/** Whether the reveal is up, as a person's tools are told: by its status line. */
function revealShown(wrapper: VueWrapper): boolean {
  return hasRole(wrapper, 'status')
}

/** A player store with a stamped board, as if mid-game. */
function stampedStore(): ReturnType<typeof usePlayerStore> {
  const player = usePlayerStore()
  player.stamps = { '0-0': true, '1-2': true }
  return player
}

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})
afterEach(() => vi.useRealTimers())

describe('KonamiEgg', () => {
  it('clears the stamps and reveals the image on the full sequence', async () => {
    const player = stampedStore()
    const wrapper = mountEgg()

    press(KONAMI)
    await wrapper.vm.$nextTick()

    expect(player.stamps).toEqual({})
    // The art is decorative (alt=""), so it has no role or name: it is the one picture.
    expect(wrapper.get('img').attributes('src')).toContain('DraniGrin.webp')
    expect(byRole(wrapper, 'status').text()).toBe("Oi, what'd you think was gonna happen?")
  })

  it('renders nothing until the code is entered', () => {
    stampedStore()
    const wrapper = mountEgg()
    expect(wrapper.element.childElementCount).toBe(0)
    expect(revealShown(wrapper)).toBe(false)
  })

  it('accepts the letters in either case', async () => {
    const player = stampedStore()
    const wrapper = mountEgg()

    press([...KONAMI.slice(0, 8), 'B', 'A'])
    await wrapper.vm.$nextTick()

    expect(player.stamps).toEqual({})
    expect(revealShown(wrapper)).toBe(true)
  })

  it('ignores a wrong sequence', async () => {
    const player = stampedStore()
    const wrapper = mountEgg()

    press([...KONAMI.slice(0, 9), 'x'])
    await wrapper.vm.$nextTick()

    expect(player.stamps).toEqual({ '0-0': true, '1-2': true })
    expect(revealShown(wrapper)).toBe(false)
  })

  it('still fires when a key is fumbled before the real run', async () => {
    // The rolling window means the trailing ten keys are what count, so a stray
    // extra Up (or any other lead-in) does not poison the attempt.
    const player = stampedStore()
    const wrapper = mountEgg()

    press(['ArrowUp', 'ArrowDown', 'ArrowUp', ...KONAMI])
    await wrapper.vm.$nextTick()

    expect(player.stamps).toEqual({})
    expect(revealShown(wrapper)).toBe(true)
  })

  it('ignores keys typed into a field', async () => {
    const player = stampedStore()
    const wrapper = mountEgg()
    const input = document.createElement('input')
    document.body.appendChild(input)

    press(KONAMI, input)
    await wrapper.vm.$nextTick()

    expect(player.stamps).toEqual({ '0-0': true, '1-2': true })
    expect(revealShown(wrapper)).toBe(false)
    input.remove()
  })

  it('removes the reveal once the animation is over', async () => {
    vi.useFakeTimers()
    stampedStore()
    const wrapper = mountEgg()

    press(KONAMI)
    await wrapper.vm.$nextTick()
    expect(revealShown(wrapper)).toBe(true)

    vi.advanceTimersByTime(3000)
    await wrapper.vm.$nextTick()
    expect(revealShown(wrapper)).toBe(false)
  })

  it('stops listening once unmounted', async () => {
    const player = stampedStore()
    const wrapper = mountEgg()
    wrapper.unmount()

    press(KONAMI)
    expect(player.stamps).toEqual({ '0-0': true, '1-2': true })
  })

  it('has nothing axe flags while the reveal shows', async () => {
    stampedStore()
    const wrapper = mountEgg()

    press(KONAMI)
    await wrapper.vm.$nextTick()

    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
