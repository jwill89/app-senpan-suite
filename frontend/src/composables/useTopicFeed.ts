/**
 * Follows a public page's live stream while the page is open: a gil lottery's
 * (stream-gil-lottery-events) or a festival dashboard's (stream-festival-events).
 * Each `gil_lottery` event carries the lottery as the public sees it now, so it is
 * handed straight to `onLottery`; nobody is sent back to the server for it. A
 * festival's stream also carries `ema_plaque`, a plaque's new status once staff
 * review it, for `onEmaPlaque`, `ema_artist`, the board's artist going away or
 * coming back, for `onEmaArtist`, and `gpose_gposer`, a gpose booth's gposer doing
 * the same, for `onGposeGposer`.
 *
 * A stream that reopens after a drop, or answers `resync`, may have missed events,
 * so `onMissed` reads the page again then. The first open needs no read: the page
 * has just made it.
 */
import { onBeforeUnmount, watch } from 'vue'
import { Feed, type TopicEvent } from '@/lib/feed'
import type {
  EmaArtistPayload,
  EmaPlaquePayload,
  GilLotteryPayload,
  GposeGposerPayload,
} from '@/api/client'

export interface TopicFeedOptions {
  /** A lottery changed where the public can see it. */
  onLottery?: (payload: GilLotteryPayload) => void
  /** A plaque of the festival's board was reviewed, or its artist request finished or reopened. */
  onEmaPlaque?: (payload: EmaPlaquePayload) => void
  /** The festival board's artist went away, or came back to take requests. */
  onEmaArtist?: (payload: EmaArtistPayload) => void
  /** A gpose booth of the festival's gposer stepped away, or came back. */
  onGposeGposer?: (payload: GposeGposerPayload) => void
  /** Events may have been missed: read the page again. */
  onMissed?: () => void
}

/**
 * Opens the stream at `url()` whenever it names one, and closes it when it doesn't or
 * the page goes. `url` is e.g. `/api/v1/gil-lotteries/3/events`.
 */
export function useTopicFeed(url: () => string | null, opts: TopicFeedOptions): void {
  let feed: Feed<TopicEvent> | null = null

  function stop(): void {
    feed?.stop()
    feed = null
  }

  watch(
    url,
    (next) => {
      stop()
      if (!next) {
        return
      }
      feed = new Feed<TopicEvent>({
        url: next,
        handlers: {
          gil_lottery: (e) => opts.onLottery?.(e.payload),
          ema_plaque: (e) => opts.onEmaPlaque?.(e.payload),
          ema_artist: (e) => opts.onEmaArtist?.(e.payload),
          gpose_gposer: (e) => opts.onGposeGposer?.(e.payload),
          resync: () => opts.onMissed?.(),
          // The heartbeat: hearing it is what keeps the Feed from calling the line dead.
          ping: () => undefined,
        },
        onOpen: (reopened) => {
          if (reopened) {
            opts.onMissed?.()
          }
        },
      })
      feed.start()
    },
    { immediate: true },
  )

  onBeforeUnmount(stop)
}
