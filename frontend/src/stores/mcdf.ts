/**
 * MCDF Library store: the admin page (Atelier Yao -> MCDF Library). The library is one
 * read (get-mcdf-library): the OneDrive connection, the room the library takes, and
 * every folder with its MCDFs and upload links. Each change answers with what it
 * changed, which is taken in place; another page's change arrives as the live stream's
 * resource_changed `mcdf`, which reads the library again.
 *
 * What reaches OneDrive (a new folder, a rename, a delete, a download) needs it
 * connected, which `available` says; the server answers 503 otherwise.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  unwrap,
  type McdfFile,
  type McdfFolder,
  type McdfLibrary,
  type McdfLinkChanges,
  type McdfUploadLink,
} from '@/api/client'
import { problemErrors } from '@/lib/api'
import { formatSize } from '@/lib/format'
import { useUiStore, type ToastType } from './ui'

/** Where connecting sends the browser: Microsoft's sign-in, then back to the page. */
export const CONNECT_URL = '/api/v1/onedrive/connect'

/** What the page says of the `?onedrive=` a connection comes back with. */
export function oneDriveResult(result: string): { text: string; type: ToastType } | null {
  switch (result) {
    case 'connected':
      return { text: 'OneDrive is connected.', type: 'success' }
    case 'denied':
      return {
        text: 'The Microsoft sign-in was declined, so OneDrive isn’t connected.',
        type: 'info',
      }
    case 'failed':
      return {
        text: 'Connecting didn’t finish: it took more than ten minutes, came back to another browser, or Microsoft refused it. Connect again.',
        type: 'error',
      }
    case 'forbidden':
      return { text: 'Only an owner connects OneDrive.', type: 'error' }
    case 'otherdrive':
      return {
        text: 'That Microsoft account’s OneDrive isn’t the one the library’s folders are in. Connect with that account.',
        type: 'error',
      }
    case 'unset':
      return {
        text: 'The server isn’t set up for OneDrive: it lacks the Microsoft app or its seal key.',
        type: 'error',
      }
    default:
      return null
  }
}

/** "8 files · 3.1 GB · 2 links": a folder's tally. */
export function folderSummary(f: McdfFolder): string {
  const files = f.files.length === 1 ? '1 file' : `${String(f.files.length)} files`
  const links = f.links.length === 1 ? '1 link' : `${String(f.links.length)} links`
  return `${files} · ${formatSize(f.bytes)} · ${links}`
}

/** What a removal says of where the files go. */
function goneFor(fullAccess: boolean): string {
  return fullAccess
    ? 'deleted from OneDrive for good'
    : 'sent to the owner’s OneDrive recycle bin, kept there 30 days'
}

export const useMcdfStore = defineStore('mcdf', () => {
  const ui = useUiStore()

  const library = ref<McdfLibrary | null>(null)
  const loading = ref(false)
  /** A folder or link being made, renamed or changed. */
  const saving = ref(false)

  const oneDrive = computed(() => library.value?.oneDrive ?? null)
  /** Whether OneDrive can be reached: the app, the seal key and an owner's sign-in. */
  const available = computed(() => {
    const o = oneDrive.value
    return !!o && o.configured && o.sealKey && o.connected
  })
  const folders = computed(() => library.value?.folders ?? [])

  /** Reads the library. `quiet` keeps what is shown while it reads, and says nothing of a failure. */
  async function loadLibrary(quiet = false): Promise<void> {
    if (!quiet) {
      loading.value = true
    }
    try {
      library.value = await unwrap(api.GET('/mcdf-library'))
    } catch (e) {
      if (!quiet) {
        ui.notify((e as Error).message, 'error')
      }
    } finally {
      loading.value = false
    }
  }

  /** Puts a folder in the list in its place by name, over the one it replaces. */
  function takeFolder(f: McdfFolder): void {
    const lib = library.value
    if (!lib) {
      return
    }
    const rest = lib.folders.filter((x) => x.id !== f.id)
    rest.push(f)
    rest.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    library.value = { ...lib, folders: rest }
  }

  /** Changes a folder in the list, leaving the rest. */
  function changeFolder(id: number, change: (f: McdfFolder) => McdfFolder): void {
    const lib = library.value
    if (lib) {
      library.value = { ...lib, folders: lib.folders.map((f) => (f.id === id ? change(f) : f)) }
    }
  }

  /** The message a refused name says, for the field; '' when the refusal wasn't about it. */
  function nameProblem(e: unknown): string {
    return problemErrors(e).find((p) => p.location === 'body.name')?.message ?? ''
  }

  /** Makes a folder, here and in OneDrive. Answers the folder, or what was wrong with its name. */
  async function createFolder(name: string): Promise<McdfFolder | { problem: string }> {
    saving.value = true
    try {
      const f = await unwrap(api.POST('/mcdf-folders', { body: { name } }))
      takeFolder(f)
      if (!f.shareLink) {
        ui.notify(
          'Folder made, without a folder link: Microsoft refused one. Make one from the folder.',
          'info',
        )
      } else {
        ui.notify('Folder made', 'success')
      }
      return f
    } catch (e) {
      const problem = nameProblem(e)
      if (!problem) {
        ui.notify((e as Error).message, 'error')
      }
      return { problem: problem || (e as Error).message }
    } finally {
      saving.value = false
    }
  }

  /** Renames a folder, here and in OneDrive. Answers '' when it is renamed, else what was wrong. */
  async function renameFolder(id: number, name: string): Promise<string> {
    saving.value = true
    try {
      takeFolder(
        await unwrap(api.PATCH('/mcdf-folders/{id}', { params: { path: { id } }, body: { name } })),
      )
      ui.notify('Folder renamed', 'success')
      return ''
    } catch (e) {
      const problem = nameProblem(e)
      if (!problem) {
        ui.notify((e as Error).message, 'error')
      }
      return problem || (e as Error).message
    } finally {
      saving.value = false
    }
  }

  async function deleteFolder(f: McdfFolder): Promise<boolean> {
    const n = f.files.length
    const held = n
      ? ` Its ${n === 1 ? 'MCDF and its screenshot are' : `${String(n)} MCDFs and their screenshots are`} ${goneFor(!!oneDrive.value?.fullAccess)}, and no backup holds them.`
      : ''
    if (
      !(await ui.confirm(
        `Delete "${f.name}"?${held} Its upload links stop working, and any upload under way through them ends.`,
        { title: 'Delete folder', confirmText: 'Delete' },
      ))
    ) {
      return false
    }
    try {
      const { recycled } = await unwrap(
        api.DELETE('/mcdf-folders/{id}', { params: { path: { id: f.id } } }),
      )
      const lib = library.value
      if (lib) {
        library.value = { ...lib, folders: lib.folders.filter((x) => x.id !== f.id) }
      }
      ui.notify(
        recycled
          ? 'Folder deleted: OneDrive keeps it in its recycle bin for 30 days.'
          : 'Folder deleted',
        'info',
      )
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  /** Makes a folder its view-only link, or a new one in place of the old, and copies it. */
  async function makeShareLink(f: McdfFolder): Promise<void> {
    if (
      f.shareLink &&
      !(await ui.confirm(
        'Make a new folder link? The old one stops working at once. Anyone holding the new one can view and download every file in this folder, outside the app.',
        { title: 'New folder link', confirmText: 'Make a new link' },
      ))
    ) {
      return
    }
    try {
      const { link } = await unwrap(
        api.POST('/mcdf-folders/{id}/share-link', { params: { path: { id: f.id } } }),
      )
      changeFolder(f.id, (x) => ({ ...x, shareLink: link, shareMissing: false }))
      ui.copyToClipboard(link, 'Folder link made and copied')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  function copyShareLink(f: McdfFolder): void {
    if (f.shareLink) {
      ui.copyToClipboard(f.shareLink, 'Folder link copied')
    }
  }

  /** Makes a folder an upload link. Answers it, or what was wrong with its label. */
  async function createLink(
    folderId: number,
    label: string,
  ): Promise<McdfUploadLink | { problem: string }> {
    saving.value = true
    try {
      const link = await unwrap(
        api.POST('/mcdf-folders/{id}/links', {
          params: { path: { id: folderId } },
          body: { label },
        }),
      )
      changeFolder(folderId, (f) => ({ ...f, links: [...f.links, link] }))
      return link
    } catch (e) {
      const problem = problemErrors(e).find((p) => p.location === 'body.label')?.message
      if (!problem) {
        ui.notify((e as Error).message, 'error')
      }
      return { problem: problem ?? (e as Error).message }
    } finally {
      saving.value = false
    }
  }

  /** Relabels an upload link, or pauses or opens it. */
  async function updateLink(l: McdfUploadLink, changes: McdfLinkChanges): Promise<boolean> {
    saving.value = true
    try {
      const next = await unwrap(
        api.PATCH('/mcdf-links/{id}', { params: { path: { id: l.id } }, body: changes }),
      )
      changeFolder(l.folderId, (f) => ({
        ...f,
        links: f.links.map((x) => (x.id === next.id ? next : x)),
      }))
      if (changes.uploadsOpen !== undefined) {
        ui.notify(changes.uploadsOpen ? 'Uploads opened' : 'Uploads paused', 'info')
      }
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      saving.value = false
    }
  }

  async function revokeLink(l: McdfUploadLink): Promise<boolean> {
    if (
      !(await ui.confirm(
        `Revoke "${l.label}"? It stops working at once, and any upload under way through it ends. The MCDFs it brought stay.`,
        { title: 'Revoke link', confirmText: 'Revoke' },
      ))
    ) {
      return false
    }
    try {
      await unwrap(api.DELETE('/mcdf-links/{id}', { params: { path: { id: l.id } } }))
      changeFolder(l.folderId, (f) => ({ ...f, links: f.links.filter((x) => x.id !== l.id) }))
      ui.notify('Link revoked', 'info')
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  function copyLink(l: Pick<McdfUploadLink, 'link'>): void {
    if (l.link) {
      ui.copyToClipboard(l.link, 'Upload link copied')
    }
  }

  async function deleteFile(file: McdfFile): Promise<boolean> {
    if (
      !(await ui.confirm(
        `Delete "${file.name}"? Its MCDF and screenshot are ${goneFor(!!oneDrive.value?.fullAccess)}, and no backup holds them.`,
        { title: 'Delete MCDF', confirmText: 'Delete' },
      ))
    ) {
      return false
    }
    try {
      const { recycled } = await unwrap(
        api.DELETE('/mcdf-files/{id}', { params: { path: { id: file.id } } }),
      )
      changeFolder(file.folderId, (f) => ({
        ...f,
        bytes: f.bytes - file.mcdfBytes - file.screenshotBytes,
        files: f.files.filter((x) => x.id !== file.id),
      }))
      const lib = library.value
      if (lib) {
        library.value = {
          ...lib,
          usedBytes: lib.usedBytes - file.mcdfBytes - file.screenshotBytes,
        }
      }
      ui.notify(
        recycled ? 'Deleted: OneDrive keeps it in its recycle bin for 30 days.' : 'MCDF deleted',
        'info',
      )
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  /** Sends the browser to Microsoft's sign-in; it comes back to the page with `?onedrive=`. */
  function connect(): void {
    window.location.assign(CONNECT_URL)
  }

  async function disconnect(): Promise<void> {
    if (
      !(await ui.confirm(
        'Disconnect OneDrive? Nothing can be uploaded, downloaded or deleted until an owner connects again. The folders, MCDFs and links stay.',
        { title: 'Disconnect OneDrive', confirmText: 'Disconnect' },
      ))
    ) {
      return
    }
    try {
      await unwrap(api.DELETE('/onedrive'))
      ui.notify('OneDrive disconnected', 'info')
      await loadLibrary(true)
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  return {
    library,
    loading,
    saving,
    oneDrive,
    available,
    folders,
    loadLibrary,
    createFolder,
    renameFolder,
    deleteFolder,
    makeShareLink,
    copyShareLink,
    createLink,
    updateLink,
    revokeLink,
    copyLink,
    deleteFile,
    connect,
    disconnect,
  }
})
