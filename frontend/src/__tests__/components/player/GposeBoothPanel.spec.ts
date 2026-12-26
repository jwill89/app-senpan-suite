import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { PublicGposeBooth, PublicGposeSignup } from '@/api/client'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GposeBoothPanel from '@/components/player/GposeBoothPanel.vue'
import { axeFindings } from '@/__tests__/axe'
import { controlLabeled } from '@/__tests__/labels'
import { allByRole, byRole, nameOf } from '@/__tests__/queries'

const T1 = '2026-08-01T18:00:00Z'
const T2 = '2026-08-01T18:15:00Z'

function booth(over: Partial<PublicGposeBooth> = {}): PublicGposeBooth {
  return {
    id: 3,
    availableFrom: null,
    availableTo: null,
    takingSignups: true,
    title: 'Lantern Gpose',
    description: 'Pay at the booth.',
    mode: 'timeslot',
    gposerName: 'Yao Shi',
    gposerAway: false,
    turnDetails: '',
    perPerson: 1,
    maxSignups: 0,
    maxWaitlist: 2,
    placesLeft: 0,
    waitlistLeft: 2,
    types: [
      { typeId: 1, name: 'Solo', price: 0, minutes: 15, starts: [T1, T2] },
      { typeId: 2, name: 'Group', price: 10000, minutes: 30, starts: [] },
    ],
    windows: [],
    festivalName: '',
    festivalPath: '',
    stallName: 'Tea Bar',
    examples: [],
    ...over,
  }
}

function signup(over: Partial<PublicGposeSignup> = {}): PublicGposeSignup {
  return {
    id: 8,
    boothId: 3,
    typeName: 'Solo',
    price: 0,
    minutes: 15,
    waitlisted: false,
    position: 1,
    slotStart: null,
    slotEnd: null,
    status: 'waiting',
    paid: false,
    calledAt: null,
    createdAt: '2026-08-01T12:00:00Z',
    photoUrl: '',
    photoExpiresAt: null,
    ...over,
  }
}

function mountPanel(props: Record<string, unknown> = {}) {
  return mount(GposeBoothPanel, {
    props: { booth: booth(), signups: [], turnstileSiteKey: '', ...props },
    global: {
      stubs: { MarkdownText: { props: ['source'], template: '<div>{{ source }}</div>' } },
    },
    attachTo: document.body,
  })
}

/**
 * What each notice bar says, as a person's tools hear it: a status today, an alert in the
 * component kit, so either counts.
 */
function notices(wrapper: ReturnType<typeof mountPanel>): string[] {
  return allByRole(wrapper, ['status', 'alert']).map((b) => b.text())
}

// Two panels at once would hold the same ids, so a label would name two controls.
enableAutoUnmount(afterEach)

describe('GposeBoothPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('names the gposer, and says gposes are on hold while they are away', async () => {
    const here = mountPanel()
    expect(here.text()).toContain('Gposes by Yao Shi')
    expect(notices(here)).toEqual([])

    const away = mountPanel({ booth: booth({ gposerName: 'Mira Sol', gposerAway: true }) })
    expect(notices(away)).toEqual([
      'Gposes are currently on hold while Mira Sol is temporarily busy with other work. Thank you for your patience!',
    ])
    // Sign-ups go on: only the gposes wait.
    expect(away.find('form').exists()).toBe(true)
    expect(await axeFindings(away.element)).toEqual([])
  })

  it('books one of the offered times as the visitor the page knows', async () => {
    const wrapper = mountPanel({
      visitorName: 'Aya',
      visitorWorld: 'Gilgamesh',
      fixedVisitor: true,
    })
    expect(wrapper.text()).toContain('Signing up as')
    // The first of the two times is picked for them.
    expect(byRole(wrapper, 'combobox', { name: 'Time' }).text()).not.toBe('')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(signup({ slotStart: T1, slotEnd: T2, position: 0 }), 201))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const body = (api.POST.mock.calls[0]?.[1] as { body: Record<string, unknown> }).body
    expect(body).toMatchObject({
      characterName: 'Aya',
      world: 'Gilgamesh',
      typeId: 1,
      slotStart: T1,
    })
    expect(wrapper.emitted('signed-up')?.[0]?.slice(1)).toEqual(['Aya', 'Gilgamesh'])
    wrapper.unmount()
  })

  it('offers the waitlist in place of a time', async () => {
    const wrapper = mountPanel({
      visitorName: 'Aya',
      visitorWorld: 'Gilgamesh',
      fixedVisitor: true,
    })
    await byRole(wrapper, 'checkbox', { name: /^Join the waitlist/ }).trigger('click')
    expect(allByRole(wrapper, 'combobox').map(nameOf)).toEqual(['Type of gpose'])
    api.POST.mockResolvedValueOnce(ok(signup({ waitlisted: true }), 201))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const body = (api.POST.mock.calls[0]?.[1] as { body: Record<string, unknown> }).body
    expect(body.waitlist).toBe(true)
    expect(body.slotStart).toBeUndefined()
    wrapper.unmount()
  })

  it('shows where the visitor stands, and stops at the per-person limit', async () => {
    const wrapper = mountPanel({
      booth: booth({ mode: 'basic', maxSignups: 4, placesLeft: 2 }),
      signups: [signup({ calledAt: '2026-08-01T18:00:00Z' })],
    })
    expect(wrapper.text()).toContain('#1 in line')
    expect(wrapper.text()).toContain('Called up')
    expect(wrapper.text()).toContain('2 of 4 places left')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('asks who is signing up when the page does not know, and says when it is full', async () => {
    const wrapper = mountPanel({
      booth: booth({ mode: 'basic', maxSignups: 2, placesLeft: 0, maxWaitlist: 1 }),
    })
    await flushPromises()
    expect(controlLabeled(wrapper, 'Character Name').element.tagName).toBe('INPUT')
    expect(wrapper.text()).toContain("you'll join the waitlist")
    expect(await axeFindings(wrapper.element)).toEqual([])
    await wrapper.setProps({
      booth: booth({
        mode: 'basic',
        maxSignups: 2,
        placesLeft: 0,
        maxWaitlist: 1,
        waitlistLeft: 0,
      }),
    })
    expect(wrapper.text()).toContain('This booth is full right now.')
    wrapper.unmount()
  })

  it('offers a finished shoot its gpose to view and download, until it is deleted', async () => {
    const url = 'https://apps.example/api/v1/gpose-photos/0123456789abcdef0123456789abcdef'
    const wrapper = mountPanel({
      signups: [
        signup({ status: 'completed', photoUrl: url, photoExpiresAt: '2026-08-02T18:00:00Z' }),
      ],
    })
    expect(wrapper.text()).toContain('Your gpose is ready')
    expect(wrapper.get('img').attributes('src')).toBe(url)
    expect(wrapper.get('img').attributes('alt')).toBe('Your Solo gpose from Lantern Gpose')
    const download = wrapper.get('a[download]')
    expect(download.attributes('href')).toBe(url)
    expect(download.text()).toContain('Download')
    expect(wrapper.text()).toContain("it's deleted after that")
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('shows the booth example gposes above the form, each opening full size', async () => {
    // Library paths, served from the site's root.
    const a = 'images/gpose_examples/lantern.png'
    const b = 'images/raffles/prize.jpg'
    const wrapper = mountPanel({ booth: booth({ examples: [a, b] }) })
    const section = wrapper.get('section[aria-label="Example gposes"]')
    const images = section.findAll('img')
    expect(images.map((i) => i.attributes('src'))).toEqual([`/${a}`, `/${b}`])
    expect(images[0]!.attributes('alt')).toContain('Example gpose 1 from Lantern Gpose')
    expect(section.findAll('a').map((l) => l.attributes('href'))).toEqual([`/${a}`, `/${b}`])
    // Ahead of the form they help decide.
    const html = wrapper.html()
    expect(html.indexOf('Example gposes')).toBeLessThan(html.indexOf('<form'))
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('sets its title at the level the page asks for, its sections one below', async () => {
    const examples = ['images/gpose_examples/a.png']
    const levels = (w: ReturnType<typeof mountPanel>) =>
      w.findAll('h2, h3, h4').map((h) => `${h.element.tagName} ${h.text()}`)

    // Under the festival dashboard's section heading.
    const dashboard = mountPanel({ booth: booth({ examples }), signups: [signup()] })
    expect(levels(dashboard)).toEqual(['H3 Lantern Gpose', 'H4 Your sign-ups', 'H4 Example gposes'])
    dashboard.unmount()

    // Right under the booth page's own title.
    const page = mountPanel({ booth: booth({ examples }), signups: [signup()], headingLevel: 2 })
    expect(levels(page)).toEqual(['H2 Lantern Gpose', 'H3 Your sign-ups', 'H3 Example gposes'])
    expect(await axeFindings(page.element)).toEqual([])
    page.unmount()
  })

  it('shows no examples section for a booth without any', () => {
    const wrapper = mountPanel()
    expect(wrapper.find('section[aria-label="Example gposes"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows a finished shoot without a gpose as done, with nothing to download', () => {
    const wrapper = mountPanel({ signups: [signup({ status: 'completed' })] })
    expect(wrapper.text()).toContain('Done')
    expect(wrapper.find('figure').exists()).toBe(false)
    expect(wrapper.find('a[download]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('says until when it takes sign-ups, and takes none once that has passed', async () => {
    const open = mountPanel({ booth: booth({ availableTo: '2026-08-01T22:00:00Z' }) })
    expect(open.text()).toContain('sign-ups open until')
    expect(open.find('form').exists()).toBe(true)
    open.unmount()

    // Past its window the line stays in view, with no form.
    const past = mountPanel({
      booth: booth({ availableTo: '2026-08-01T17:00:00Z', takingSignups: false }),
      signups: [signup()],
    })
    expect(past.text()).toContain('This booth is no longer taking sign-ups.')
    expect(past.text()).not.toContain('Book a time below')
    expect(past.find('form').exists()).toBe(false)
    expect(past.find('section[aria-label="Your sign-ups"]').exists()).toBe(true)
    expect(await axeFindings(past.element)).toEqual([])
    past.unmount()
  })

  it('takes no sign-up at a closed booth, keeping the gpose there', async () => {
    const url = 'https://apps.example/api/v1/gpose-photos/0123456789abcdef0123456789abcdef'
    const wrapper = mountPanel({
      closed: true,
      visitorName: 'Aya',
      visitorWorld: 'Gilgamesh',
      fixedVisitor: true,
      signups: [
        signup({ status: 'completed', photoUrl: url, photoExpiresAt: '2026-08-02T18:00:00Z' }),
      ],
    })
    expect(wrapper.text()).toContain('This booth is closed.')
    expect(wrapper.text()).not.toContain('Book a time below')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.get('a[download]').attributes('href')).toBe(url)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })
})
