/**
 * An upload link's page (/mcdf-upload/:id): the link, and sending an MCDF through it.
 *
 * The MCDF goes a piece at a time (the link's pieceBytes), each from where OneDrive's
 * upload stands. A piece that fails for want of the network or a busy Microsoft is sent
 * again at the same place after a pause, since starting over would take the bot check
 * again. Once it has all arrived, the screenshot and the comment finish it. The upload
 * is kept until it finishes, so a refused screenshot is chosen again without sending
 * the MCDF twice; and choosing the same file through the link again, after a reload or
 * a stop, carries on from what OneDrive has.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  unwrap,
  type McdfFinished,
  type McdfUploadState,
  type PublicMcdfLink,
} from '@/api/client'
import { ApiError, apiUpload, problemErrors } from '@/lib/api'

/** The pauses before each retry of a piece or a finish, in seconds. */
export const RETRY_WAITS = [2, 5, 10, 20, 30]

/** Where an upload stands on the page. */
export type UploadStep = 'idle' | 'sending' | 'finishing' | 'done'

/** The answers to the fields the server judges: the screenshot and the comment. */
export interface FieldProblems {
  screenshot?: string
  comment?: string
}

/** The file an upload is of, as the server matches it to carry on. */
function fileKey(f: File): string {
  return `${f.name}\n${f.size}\n${f.lastModified}`
}

/**
 * Whether a failed call is worth sending again as it was: the network dropped (status
 * 0), the piece didn't all arrive (400), too many at once (429), or Microsoft or the
 * proxy was busy (502, 504, and a 503 that says when to come back).
 */
export function retryable(e: unknown, piece: boolean): boolean {
  if (!(e instanceof ApiError)) {
    return false
  }
  switch (e.status) {
    case 0:
    case 429:
    case 502:
    case 504:
      return true
    case 400:
      return piece
    case 503:
      return e.retryAfter > 0
    default:
      return false
  }
}

export const useMcdfUploadStore = defineStore('mcdfUpload', () => {
  const link = ref<PublicMcdfLink | null>(null)
  const loading = ref(false)
  const notFound = ref(false)

  const step = ref<UploadStep>('idle')
  /** What OneDrive has, with what of the piece in flight has gone. */
  const sent = ref(0)
  const total = ref(0)
  /** Where a carried-on upload began; 0 for a fresh one. */
  const carriedFrom = ref(0)
  /** The seconds until a failed piece or finish is sent again; 0 when nothing waits. */
  const waiting = ref(0)
  /** Why the upload stopped, in the server's words; '' when it didn't. */
  const problem = ref('')
  /** Whether choosing the same file again carries on from what arrived. */
  const canCarryOn = ref(false)
  const fieldProblems = ref<FieldProblems>({})
  /** The MCDF's name in the library, once it is there. */
  const finishedName = ref('')

  /** The upload under way, kept until it finishes or is canceled. */
  const upload = ref<(McdfUploadState & { key: string }) | null>(null)
  let controller: AbortController | null = null

  const busy = computed(() => step.value === 'sending' || step.value === 'finishing')
  /** Whether an upload is kept: under way, or arrived and waiting on its screenshot. */
  const kept = computed(() => upload.value !== null)
  const percent = computed(() => (total.value ? (sent.value / total.value) * 100 : -1))

  async function loadLink(id: number): Promise<void> {
    loading.value = true
    notFound.value = false
    try {
      link.value = await unwrap(api.GET('/mcdf-links/{id}/public', { params: { path: { id } } }))
    } catch (e) {
      link.value = null
      notFound.value = true
      if (!(e instanceof ApiError && e.status === 404)) {
        problem.value = (e as Error).message
      }
    } finally {
      loading.value = false
    }
  }

  /** Whether sending this file again only finishes it: it has all arrived already. */
  function arrived(file: File): boolean {
    return (
      !!upload.value &&
      upload.value.key === fileKey(file) &&
      upload.value.received === upload.value.bytes
    )
  }

  /** Waits a retry's pause, counting it down; false when the upload was canceled meanwhile. */
  async function pause(seconds: number, signal: AbortSignal): Promise<boolean> {
    for (let left = seconds; left > 0; left--) {
      waiting.value = left
      await new Promise((r) => window.setTimeout(r, 1000))
      if (signal.aborted) {
        waiting.value = 0
        return false
      }
    }
    waiting.value = 0
    return true
  }

  /** Runs a call, sending it again after each pause while it fails in a way worth it. */
  async function withRetries<T>(
    call: () => Promise<T>,
    piece: boolean,
    signal: AbortSignal,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call()
      } catch (e) {
        const wait = RETRY_WAITS[attempt]
        if (signal.aborted || wait === undefined || !retryable(e, piece)) {
          throw e
        }
        if (!(await pause(Math.max(wait, (e as ApiError).retryAfter), signal))) {
          throw e
        }
      }
    }
  }

  function stop(e: unknown, carryOn: boolean): void {
    step.value = 'idle'
    waiting.value = 0
    if (controller?.signal.aborted) {
      return
    }
    problem.value = (e as Error).message
    canCarryOn.value = carryOn
  }

  /** Opens the upload, or finds the one of this file under way. */
  async function start(l: PublicMcdfLink, file: File, turnstileToken: string): Promise<boolean> {
    try {
      const state = await unwrap(
        api.POST('/mcdf-links/{id}/uploads', {
          params: { path: { id: l.id } },
          body: {
            fileName: file.name,
            fileModified: file.lastModified,
            bytes: file.size,
            turnstileToken,
          },
        }),
      )
      upload.value = { ...state, key: fileKey(file) }
      carriedFrom.value = state.received
      sent.value = state.received
      return true
    } catch (e) {
      stop(e, false)
      return false
    }
  }

  /** Sends the rest of the MCDF, a piece at a time. */
  async function sendPieces(file: File, signal: AbortSignal): Promise<boolean> {
    const u = upload.value
    if (!u) {
      return false
    }
    while (u.received < u.bytes) {
      const offset = u.received
      const piece = file.slice(offset, Math.min(offset + u.pieceBytes, u.bytes))
      try {
        const state = await withRetries(
          () =>
            apiUpload<McdfUploadState>(`mcdf-uploads/${u.id}?offset=${offset}`, piece, {
              method: 'PUT',
              signal,
              skipAuthRedirect: true,
              onProgress: (p) => {
                sent.value = offset + (piece.size * p) / 100
              },
            }),
          true,
          signal,
        )
        u.received = state.received
        sent.value = state.received
      } catch (e) {
        // Gone at OneDrive (404) or not an MCDF (422): nothing is kept to carry on from.
        // After failing every retry the upload waits at OneDrive, a day at most, for the
        // same file chosen again.
        const status = e instanceof ApiError ? e.status : 0
        if (status === 404 || status === 422) {
          upload.value = null
        }
        stop(e, upload.value !== null && retryable(e, true))
        return false
      }
    }
    return true
  }

  /** Puts the screenshot beside the MCDF and records it with its comment. */
  async function finish(screenshot: File, comment: string, signal: AbortSignal): Promise<boolean> {
    const u = upload.value
    if (!u) {
      return false
    }
    step.value = 'finishing'
    try {
      const out = await withRetries(
        () => {
          const form = new FormData()
          form.append('screenshot', screenshot)
          if (comment) {
            form.append('comment', comment)
          }
          return apiUpload<McdfFinished>(`mcdf-uploads/${u.id}/finish`, form, {
            signal,
            skipAuthRedirect: true,
          })
        },
        false,
        signal,
      )
      upload.value = null
      finishedName.value = out.name
      step.value = 'done'
      return true
    } catch (e) {
      const fields: FieldProblems = {}
      for (const { location, message } of problemErrors(e)) {
        if (location === 'body.screenshot') {
          fields.screenshot = message
        } else if (location === 'body.comment') {
          fields.comment = message
        }
      }
      if (e instanceof ApiError && e.status === 413) {
        fields.screenshot = e.message
      }
      if (e instanceof ApiError && e.status === 404) {
        upload.value = null
      }
      fieldProblems.value = fields
      if (fields.screenshot || fields.comment) {
        step.value = 'idle'
        return false
      }
      stop(e, false)
      return false
    }
  }

  /**
   * Sends the MCDF, then finishes it with its screenshot and comment. An upload of this
   * file that has all arrived already is only finished, which takes no bot check.
   */
  async function send(
    file: File,
    screenshot: File,
    comment: string,
    turnstileToken: string,
  ): Promise<boolean> {
    const l = link.value
    if (!l || busy.value) {
      return false
    }
    problem.value = ''
    canCarryOn.value = false
    fieldProblems.value = {}
    controller = new AbortController()
    const { signal } = controller
    total.value = file.size
    step.value = 'sending'
    if (arrived(file)) {
      sent.value = file.size
    } else {
      carriedFrom.value = 0
      sent.value = 0
      if (!(await start(l, file, turnstileToken)) || !(await sendPieces(file, signal))) {
        return false
      }
    }
    return finish(screenshot, comment.trim(), signal)
  }

  /** Stops an upload under way and ends it at OneDrive, or lets go of one kept. */
  async function cancel(): Promise<void> {
    controller?.abort()
    const u = upload.value
    upload.value = null
    step.value = 'idle'
    waiting.value = 0
    sent.value = 0
    carriedFrom.value = 0
    problem.value = ''
    canCarryOn.value = false
    if (u) {
      try {
        await unwrap(api.DELETE('/mcdf-uploads/{id}', { params: { path: { id: u.id } } }))
      } catch {
        // Ended already, or out of reach: the daily check gives up an upload left a day.
      }
    }
  }

  /** Clears the page for another upload, once one is done. */
  function another(): void {
    step.value = 'idle'
    sent.value = 0
    total.value = 0
    carriedFrom.value = 0
    finishedName.value = ''
    problem.value = ''
    canCarryOn.value = false
    fieldProblems.value = {}
  }

  return {
    link,
    loading,
    notFound,
    step,
    sent,
    total,
    carriedFrom,
    waiting,
    problem,
    canCarryOn,
    fieldProblems,
    finishedName,
    busy,
    kept,
    percent,
    loadLink,
    arrived,
    send,
    cancel,
    another,
  }
})
