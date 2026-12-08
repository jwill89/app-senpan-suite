import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The store reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const refused = (
  status: number,
  detail: string,
  errors?: { location: string; message: string }[],
) => ({
  error: { title: 'Refused', detail, ...(errors ? { errors } : {}) },
  response: new Response(null, { status }),
})
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PATCH: vi.fn(),
  DELETE: vi.fn(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import { folderSummary, oneDriveResult, useMcdfStore } from '@/stores/mcdf'
import { useUiStore } from '@/stores/ui'
import {
  mcdfFile,
  mcdfFolder,
  mcdfLibrary,
  mcdfLink,
  oneDriveStatus,
} from '@/__tests__/mcdfFixtures'

async function loaded() {
  api.GET.mockResolvedValue(ok(mcdfLibrary()))
  const store = useMcdfStore()
  await store.loadLibrary()
  return store
}

describe('mcdf store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('says what each OneDrive result means, and nothing of another', () => {
    expect(oneDriveResult('connected')).toEqual({ text: 'OneDrive is connected.', type: 'success' })
    expect(oneDriveResult('forbidden')?.type).toBe('error')
    expect(oneDriveResult('denied')?.type).toBe('info')
    expect(oneDriveResult('something')).toBeNull()
  })

  it('tallies a folder', () => {
    expect(folderSummary(mcdfFolder())).toBe('1 file · 302.0 MB · 1 link')
    expect(folderSummary(mcdfFolder({ files: [], links: [], bytes: 0 }))).toBe(
      '0 files · 0 B · 0 links',
    )
  })

  it('reads the library and says whether OneDrive can be reached', async () => {
    const store = await loaded()
    expect(api.GET).toHaveBeenCalledWith('/mcdf-library')
    expect(store.folders.map((f) => f.name)).toEqual(['Glamours'])
    expect(store.available).toBe(true)

    api.GET.mockResolvedValue(ok(mcdfLibrary({ oneDrive: oneDriveStatus({ connected: false }) })))
    await store.loadLibrary(true)
    expect(store.available).toBe(false)
  })

  it('makes a folder in its place by name, and answers a refused name for the field', async () => {
    const store = await loaded()
    api.POST.mockResolvedValueOnce(
      ok(mcdfFolder({ id: 2, name: 'Armor', files: [], links: [] }), 201),
    )
    const made = await store.createFolder('Armor')
    expect('id' in made && made.id).toBe(2)
    expect(store.folders.map((f) => f.name)).toEqual(['Armor', 'Glamours'])

    const notify = vi.spyOn(useUiStore(), 'notify')
    api.POST.mockResolvedValueOnce(
      refused(409, 'Taken', [{ location: 'body.name', message: 'A folder has that name.' }]),
    )
    expect(await store.createFolder('glamours')).toEqual({ problem: 'A folder has that name.' })
    expect(notify).not.toHaveBeenCalled()
  })

  it('says when a folder is made without its folder link', async () => {
    const store = await loaded()
    const notify = vi.spyOn(useUiStore(), 'notify')
    api.POST.mockResolvedValueOnce(ok(mcdfFolder({ id: 2, name: 'Armor', shareLink: null }), 201))
    await store.createFolder('Armor')
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('without a folder link'), 'info')
  })

  it('asks before deleting a folder, then takes it out', async () => {
    const store = await loaded()
    const ui = useUiStore()
    const confirm = vi.spyOn(ui, 'confirm').mockResolvedValueOnce(false)
    expect(await store.deleteFolder(store.folders[0]!)).toBe(false)
    expect(api.DELETE).not.toHaveBeenCalled()
    expect(confirm.mock.calls[0]?.[0]).toContain('sent to the owner’s OneDrive recycle bin')

    confirm.mockResolvedValueOnce(true)
    api.DELETE.mockResolvedValueOnce(ok({ recycled: true }))
    const notify = vi.spyOn(ui, 'notify')
    expect(await store.deleteFolder(store.folders[0]!)).toBe(true)
    expect(api.DELETE).toHaveBeenCalledWith('/mcdf-folders/{id}', { params: { path: { id: 1 } } })
    expect(store.folders).toEqual([])
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('recycle bin'), 'info')
  })

  it('asks before replacing a folder link, then copies the new one', async () => {
    const store = await loaded()
    const ui = useUiStore()
    vi.spyOn(ui, 'confirm').mockResolvedValueOnce(true)
    const copy = vi.spyOn(ui, 'copyToClipboard').mockImplementation(() => undefined)
    api.POST.mockResolvedValueOnce(ok({ link: 'https://1drv.ms/f/s!new' }))
    await store.makeShareLink(store.folders[0]!)
    expect(store.folders[0]?.shareLink).toBe('https://1drv.ms/f/s!new')
    expect(copy).toHaveBeenCalledWith('https://1drv.ms/f/s!new', 'Folder link made and copied')
  })

  it('makes, pauses and revokes an upload link', async () => {
    const store = await loaded()
    const ui = useUiStore()
    api.POST.mockResolvedValueOnce(ok(mcdfLink({ id: 22, label: 'Drani' }), 201))
    await store.createLink(1, 'Drani')
    expect(store.folders[0]?.links.map((l) => l.label)).toEqual(['Tara', 'Drani'])

    api.PATCH.mockResolvedValueOnce(ok(mcdfLink({ id: 22, label: 'Drani', uploadsOpen: false })))
    expect(await store.updateLink(store.folders[0]!.links[1]!, { uploadsOpen: false })).toBe(true)
    expect(store.folders[0]?.links[1]?.uploadsOpen).toBe(false)

    vi.spyOn(ui, 'confirm').mockResolvedValueOnce(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    expect(await store.revokeLink(store.folders[0]!.links[1]!)).toBe(true)
    expect(store.folders[0]?.links.map((l) => l.label)).toEqual(['Tara'])
  })

  it('takes a deleted MCDF out of its folder and the room used', async () => {
    const store = await loaded()
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValueOnce(true)
    api.DELETE.mockResolvedValueOnce(ok({ recycled: false }))
    expect(await store.deleteFile(mcdfFile())).toBe(true)
    expect(store.folders[0]?.files).toEqual([])
    expect(store.folders[0]?.bytes).toBe(0)
    expect(store.library?.usedBytes).toBe(0)
  })

  it('asks before disconnecting, then reads the library again', async () => {
    const store = await loaded()
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValueOnce(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    api.GET.mockResolvedValueOnce(
      ok(mcdfLibrary({ oneDrive: oneDriveStatus({ connected: false }) })),
    )
    await store.disconnect()
    expect(api.DELETE).toHaveBeenCalledWith('/onedrive')
    expect(store.available).toBe(false)
  })
})
