/**
 * UI store: toast notifications, sticky alerts, the question before an action, and copying.
 *
 * Toasts and questions are the component kit's, drawn by its hosts in App.vue; this keeps
 * Senpan's short calls for them, and its defaults. A toast goes by itself after a while.
 * Alerts are the other kind: they ask someone to go and do something, so they stack and
 * stay until dismissed (StickyAlerts.vue).
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { confirm as askFirst, copyText, useToast } from '@jwill89/shared-components-vue'
import type { FeedStatus } from '@/lib/feed'

export type ToastType = 'info' | 'success' | 'error'

/** A sticky alert: stays on screen, stacked with any others, until dismissed. */
export interface UiAlert {
  id: number
  title: string
  message: string
  /** Optional button that takes the reader to where they can act on it. */
  action?: { label: string; to: string }
  /** The solid icon beside the title; an unlocked padlock when left out. */
  icon?: string
}

/** What the question before an action may set besides its words. */
export interface ConfirmOptions {
  title?: string
  /** Label for the confirm button (default "Confirm"). */
  confirmText?: string
  /** Label for the cancel button (default "Cancel"). */
  cancelText?: string
  /** Whether going ahead can't be undone, which the button's color says. Default true. */
  danger?: boolean
}

export const useUiStore = defineStore('ui', () => {
  const toasts = useToast()

  // -- Route loading ----------------------------------------------------------
  // True while a route navigation is in flight (async guard + lazy chunk fetch),
  // driving the top progress bar. Set from the router guards (see src/router).
  const routeLoading = ref(false)
  function setRouteLoading(v: boolean): void {
    routeLoading.value = v
  }

  // -- Live stream status ---------------------------------------------------------
  // Where the page's live stream is, so the player view can show a "Live" /
  // "Reconnecting..." badge. Set by the useLiveEvents composable.
  const feedStatus = ref<FeedStatus>('closed')
  function setFeedStatus(s: FeedStatus): void {
    feedStatus.value = s
  }

  /**
   * Asks before an action, and resolves to whether to go ahead.
   *
   * @example if (!(await ui.confirm('Delete this?'))) return
   */
  function confirm(message: string, opts: ConfirmOptions = {}): Promise<boolean> {
    return askFirst({
      message,
      title: opts.title ?? 'Are you sure?',
      confirmLabel: opts.confirmText ?? 'Confirm',
      cancelLabel: opts.cancelText ?? 'Cancel',
      danger: opts.danger ?? true,
    })
  }

  /**
   * Shows a toast that goes by itself: after `duration` ms where a message needs longer to
   * read (a winner's), else after its kind's while. Whoever reads it can dismiss it sooner.
   */
  function notify(message: string, type: ToastType = 'info', duration?: number): void {
    toasts[type](message, undefined, duration === undefined ? {} : { duration })
  }

  // -- Sticky alerts ------------------------------------------------------------
  // Apart from the toasts, which go by themselves: someone still has to act on an alert,
  // and who raised it takes it down when there is nothing left to do.
  const alerts = ref<UiAlert[]>([])
  let nextAlertId = 1

  /** Shows a sticky alert and returns its id (for `dismissAlert`). */
  function alert(a: Omit<UiAlert, 'id'>): number {
    const id = nextAlertId++
    alerts.value.push({ id, ...a })
    return id
  }

  /** Removes one alert. */
  function dismissAlert(id: number): void {
    alerts.value = alerts.value.filter((a) => a.id !== id)
  }

  /** Copies text to the clipboard and shows a toast. Pass `successMsg` to combine
   *  the copy confirmation into a caller-specific message (one toast, not two). */
  function copyToClipboard(text: string, successMsg = 'Copied to clipboard!'): void {
    void copyText(text).then((copied) =>
      copied ? notify(successMsg, 'success') : notify('Failed to copy', 'error'),
    )
  }

  return {
    routeLoading,
    setRouteLoading,
    feedStatus,
    setFeedStatus,
    notify,
    alerts,
    alert,
    dismissAlert,
    confirm,
    copyToClipboard,
  }
})
