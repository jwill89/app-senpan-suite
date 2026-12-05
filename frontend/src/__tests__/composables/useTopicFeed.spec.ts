import { describe, it, expect, beforeEach, vi } from 'vitest'
import { defineComponent, h as render, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import type { FeedOptions } from '@/lib/feed'

// Capture each stream the composable opens: its options and whether it is running.
const h = vi.hoisted(() => ({
  feeds: [] as { opts: FeedOptions<{ type: string }>; running: boolean }[],
}))
vi.mock('@/lib/feed', () => ({
  Feed: class {
    entry: { opts: FeedOptions<{ type: string }>; running: boolean }
    constructor(opts: FeedOptions<{ type: string }>) {
      this.entry = { opts, running: false }
      h.feeds.push(this.entry)
    }
    start() {
      this.entry.running = true
    }
    stop() {
      this.entry.running = false
    }
  },
}))

import { useTopicFeed } from '@/composables/useTopicFeed'
import { publicGilLottery } from '@/__tests__/gilLotteryFixtures'

type Handlers = Record<string, (e: unknown) => void>

function host(url: () => string | null) {
  const onLottery = vi.fn()
  const onEmaPlaque = vi.fn()
  const onEmaArtist = vi.fn()
  const onMissed = vi.fn()
  const wrapper = mount(
    defineComponent({
      setup() {
        useTopicFeed(url, { onLottery, onEmaPlaque, onEmaArtist, onMissed })
        return () => render('div')
      },
    }),
  )
  return { wrapper, onLottery, onEmaPlaque, onEmaArtist, onMissed }
}

describe('useTopicFeed', () => {
  beforeEach(() => {
    h.feeds = []
  })

  it('opens the stream the page names and hands each lottery on', () => {
    const { onLottery } = host(() => '/api/v1/gil-lotteries/4/events')
    expect(h.feeds).toHaveLength(1)
    expect(h.feeds[0]!.opts.url).toBe('/api/v1/gil-lotteries/4/events')
    expect(h.feeds[0]!.running).toBe(true)
    const payload = { id: 4, lottery: publicGilLottery() }
    ;(h.feeds[0]!.opts.handlers as Handlers).gil_lottery!({ type: 'gil_lottery', payload })
    expect(onLottery).toHaveBeenCalledWith(payload)
  })

  it("hands each of a festival's plaques on", () => {
    const { onEmaPlaque } = host(() => '/api/v1/festivals/7/events')
    const payload = { id: 5, status: 'rejected' }
    ;(h.feeds[0]!.opts.handlers as Handlers).ema_plaque!({ type: 'ema_plaque', payload })
    expect(onEmaPlaque).toHaveBeenCalledWith(payload)
  })

  it("hands on the festival's artist going away or coming back", () => {
    const { onEmaArtist } = host(() => '/api/v1/festivals/7/events')
    const payload = { boardId: 1, away: true }
    ;(h.feeds[0]!.opts.handlers as Handlers).ema_artist!({ type: 'ema_artist', payload })
    expect(onEmaArtist).toHaveBeenCalledWith(payload)
  })

  it('reads the page again after a drop or a resync, not on the first open', () => {
    const { onMissed } = host(() => '/api/v1/festivals/7/events')
    const opts = h.feeds[0]!.opts
    opts.onOpen?.(false)
    expect(onMissed).not.toHaveBeenCalled()
    opts.onOpen?.(true)
    ;(opts.handlers as Handlers).resync!({ type: 'resync', payload: {} })
    expect(onMissed).toHaveBeenCalledTimes(2)
  })

  it('follows the URL as it changes, and closes with the page', async () => {
    const url = ref<string | null>(null)
    const { wrapper } = host(() => url.value)
    expect(h.feeds).toHaveLength(0)
    url.value = '/api/v1/gil-lotteries/4/events'
    await nextTick()
    url.value = '/api/v1/gil-lotteries/5/events'
    await nextTick()
    expect(h.feeds.map((f) => f.running)).toEqual([false, true])
    wrapper.unmount()
    expect(h.feeds[1]!.running).toBe(false)
  })
})
