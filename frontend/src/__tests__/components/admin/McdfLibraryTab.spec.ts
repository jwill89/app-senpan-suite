import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import type { McdfLibrary } from '@/api/client'

// The page reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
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

import McdfLibraryTab from '@/components/admin/McdfLibraryTab.vue'
import { useMcdfStore } from '@/stores/mcdf'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { mcdfFolder, mcdfLibrary, oneDriveStatus } from '@/__tests__/mcdfFixtures'
import { allByRole, byRole, controlledBy, hasRole } from '@/__tests__/queries'

let library: McdfLibrary = mcdfLibrary()
let router: Router

async function mountTab(path = '/admin/atelier/mcdf'): Promise<VueWrapper> {
  api.GET.mockImplementation(() => Promise.resolve(ok(library)))
  router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/admin/atelier/mcdf', component: { template: '<div />' } }],
  })
  await router.push(path)
  // The admin shell reads the library when the page opens; the page only shows it.
  await useMcdfStore().loadLibrary()
  const wrapper = mount(McdfLibraryTab, {
    global: { plugins: [router] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

type Scope = VueWrapper | DOMWrapper<Element>

/** The page the tab is in: the component kit draws a dialog outside it, in a portal. */
const page = () => new DOMWrapper(document.body)

const button = (w: Scope, name: string) => byRole(w, 'button', { name })

/** The one dialog open. */
const dialog = () => byRole(page(), 'dialog')

/** The controls that fold a folder open and shut, one per folder shown. */
const folderToggles = (w: Scope) =>
  allByRole(w, 'button').filter((b) => b.attributes('aria-expanded') !== undefined)

/** The control folding a folder, named by the folder and its tally. */
const folderToggle = (w: Scope, folder: string) =>
  byRole(w, 'button', { name: new RegExp(`^${folder}\\b`) })

/** What a control's description reads: a refused value's problem, as a screen reader hears it. */
function description(control: DOMWrapper<Element>): string {
  return (control.attributes('aria-describedby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
    .join(' ')
}

/** Sends a dialog's form the way a person does: with its submit button. */
const send = (within: Scope, name: string) => button(within, name).trigger('click')

/** A switch's state as assistive technology reads it ('true' or 'false'), or a checkbox's. */
const checkedState = (control: DOMWrapper<Element>) =>
  control.attributes('aria-checked') ?? String((control.element as HTMLInputElement).checked)

describe('McdfLibraryTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    library = mcdfLibrary()
    document.body.innerHTML = ''
  })

  it('shows the connection and a fold per folder, with its MCDFs once opened', async () => {
    const wrapper = await mountTab()
    expect(wrapper.text()).toContain('Connected by yao')
    expect(wrapper.text()).toContain('302.0 MB of 20.0 GB used')
    const toggle = folderToggle(wrapper, 'Glamours')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.text()).toContain('1 file · 302.0 MB · 1 link')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await toggle.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.open).toBe('1')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const table = byRole(controlledBy(wrapper, toggle), ['table', 'grid'])
    expect(table.text()).toContain('Tara Summer')
    expect(table.text()).toContain('For the summer set.')
    expect(byRole(wrapper, 'link', { name: 'Download Tara Summer' }).attributes('href')).toBe(
      '/api/v1/mcdf-files/11/download',
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('says a OneDrive result once and takes it off the address', async () => {
    const notify = vi.spyOn(useUiStore(), 'notify')
    const wrapper = await mountTab('/admin/atelier/mcdf?onedrive=connected')
    expect(notify).toHaveBeenCalledWith('OneDrive is connected.', 'success')
    expect(router.currentRoute.value.query.onedrive).toBeUndefined()
    wrapper.unmount()
  })

  it('finds a folder by an MCDF in it, saying how many match', async () => {
    library = mcdfLibrary({
      folders: [mcdfFolder({ id: 2, name: 'Armor', files: [], links: [], bytes: 0 }), mcdfFolder()],
    })
    const wrapper = await mountTab('/admin/atelier/mcdf?q=summer')
    expect(folderToggles(wrapper).length).toBe(1)
    expect(wrapper.text()).toContain('1 of 1 file matches')

    await router.replace({ query: { q: 'nothing like it' } })
    await flushPromises()
    expect(wrapper.text()).toContain('No folders or MCDFs match the search.')
    wrapper.unmount()
  })

  it('says why the library can’t be reached, and offers nothing that reaches it', async () => {
    library = mcdfLibrary({
      oneDrive: oneDriveStatus({ configured: false, connected: false, canConnect: true }),
      folders: [mcdfFolder({ shareLink: null })],
    })
    const wrapper = await mountTab('/admin/atelier/mcdf?open=1')
    expect(wrapper.text()).toContain('The server lacks the Microsoft app')
    expect(button(wrapper, 'New Folder').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Make Folder Link for Glamours').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Delete Glamours').attributes('disabled')).toBeDefined()
    expect(hasRole(wrapper, ['button', 'link'], { name: /Connect/ })).toBe(false)
    expect(hasRole(wrapper, ['link', 'button'], { name: 'Download Tara Summer' })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('offers an owner to connect a OneDrive that isn’t', async () => {
    library = mcdfLibrary({ oneDrive: oneDriveStatus({ connected: false, connectedBy: null }) })
    const wrapper = await mountTab()
    expect(wrapper.text()).toContain('Connect it with the Microsoft account the library lives in.')
    // A button today; it opens Microsoft's sign-in, which the kit may draw as a link.
    expect(hasRole(wrapper, ['button', 'link'], { name: 'Connect' })).toBe(true)
    wrapper.unmount()
  })

  it('makes a folder, then opens it and its links', async () => {
    const wrapper = await mountTab()
    api.POST.mockResolvedValueOnce(
      ok(mcdfFolder({ id: 2, name: 'Armor', files: [], links: [], bytes: 0 }), 201),
    )
    await button(wrapper, 'New Folder').trigger('click')
    const made = byRole(page(), 'dialog', { name: 'New folder' })
    expect(made.text()).toContain('New Folder')
    expect(await axeFindings(made.element)).toEqual([])
    await byRole(made, 'textbox', { name: 'Name' }).setValue('Armor')
    await send(made, 'Make Folder')
    await flushPromises()

    expect(api.POST).toHaveBeenCalledWith('/mcdf-folders', { body: { name: 'Armor' } })
    expect(router.currentRoute.value.query.open).toBe('2')
    expect(byRole(page(), 'dialog', { name: 'Links of Armor' }).text()).toContain('Links: Armor')
    wrapper.unmount()
  })

  it('renames a folder, showing a refused name beside its field', async () => {
    const wrapper = await mountTab()
    await button(wrapper, 'Rename Glamours').trigger('click')
    const renaming = byRole(page(), 'dialog', { name: 'Rename folder' })
    const input = byRole(renaming, 'textbox', { name: 'Name' })
    expect((input.element as HTMLInputElement).value).toBe('Glamours')

    await input.setValue('Glam: Summer')
    await send(renaming, 'Rename')
    expect(description(input)).toContain('OneDrive takes no')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(api.PATCH).not.toHaveBeenCalled()
    expect(await axeFindings(renaming.element)).toEqual([])

    api.PATCH.mockResolvedValueOnce(ok(mcdfFolder({ name: 'Summer Glamours' })))
    await input.setValue('Summer Glamours')
    await send(renaming, 'Rename')
    await flushPromises()
    expect(hasRole(page(), 'dialog')).toBe(false)
    expect(wrapper.text()).toContain('Summer Glamours')
    wrapper.unmount()
  })

  it('shows a folder’s links, makes one and pauses one', async () => {
    const wrapper = await mountTab()
    await button(wrapper, 'Links of Glamours').trigger('click')
    const links = byRole(page(), 'dialog', { name: 'Links of Glamours' })
    expect(links.text()).toContain('Tara')
    expect(byRole(links, 'textbox', { name: 'Folder link' }).element).toHaveProperty(
      'value',
      'https://1drv.ms/f/s!example',
    )
    expect(await axeFindings(links.element)).toEqual([])

    const label = () => byRole(links, 'textbox', { name: "New link's label" })
    await label().setValue('tara')
    expect(links.text()).toContain('Another link has this label')
    await label().setValue('')
    await send(links, 'New Link')
    expect(description(label())).toContain('Give the link a label')

    api.POST.mockResolvedValueOnce(
      ok(
        {
          ...library.folders[0]!.links[0]!,
          id: 22,
          label: 'Drani',
          link: 'https://apps.senpan.cafe/u/new',
          files: 0,
          lastUsedAt: null,
        },
        201,
      ),
    )
    await label().setValue('Drani')
    await send(links, 'New Link')
    await flushPromises()
    expect(byRole(links, 'textbox', { name: "Drani's link" }).element).toHaveProperty(
      'value',
      'https://apps.senpan.cafe/u/new',
    )

    api.PATCH.mockResolvedValueOnce(ok({ ...library.folders[0]!.links[0]!, uploadsOpen: false }))
    // A switch today; the kit may draw it as a checkbox.
    const accepting = () =>
      byRole(dialog(), ['switch', 'checkbox'], { name: 'Tara accepts uploads' })
    const pause = accepting()
    expect(checkedState(pause)).toBe('true')
    await pause.trigger('click')
    await flushPromises()
    expect(api.PATCH).toHaveBeenCalledWith('/mcdf-links/{id}', {
      params: { path: { id: 21 } },
      body: { uploadsOpen: false },
    })
    expect(checkedState(accepting())).toBe('false')
    expect(await axeFindings(dialog().element)).toEqual([])
    wrapper.unmount()
  })

  it('deletes an MCDF after asking', async () => {
    const wrapper = await mountTab('/admin/atelier/mcdf?open=1')
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValueOnce(true)
    api.DELETE.mockResolvedValueOnce(ok({ recycled: true }))
    await button(wrapper, 'Delete Tara Summer').trigger('click')
    await flushPromises()
    expect(api.DELETE).toHaveBeenCalledWith('/mcdf-files/{id}', { params: { path: { id: 11 } } })
    expect(wrapper.text()).toContain('No MCDFs')
    wrapper.unmount()
  })
})
