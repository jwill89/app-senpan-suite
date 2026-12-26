import type { Page } from '@playwright/test'
import { axeAAA, expect, test, toast } from './fixtures.ts'

const RALLY = 'Lantern Stamp Rally'

interface RallyList {
  stampRallies: { id: number; title: string }[]
}

interface RallyDetail {
  stampRally: {
    stamps: { password: string; placement: { x: number; width: number } }[]
    prizes: { name: string; requiresAllStamps: boolean }[]
  }
}

const rallyRow = (page: Page) => page.getByRole('button', { name: RALLY, exact: true })

// Whatever a failed try left behind too, so a retry starts without it.
test.afterEach(async ({ staff }) => {
  const list = (await (await staff.get('/api/v1/stamp-rallies')).json()) as RallyList
  for (const rally of list.stampRallies.filter((r) => r.title === RALLY)) {
    expect((await staff.delete(`/api/v1/stamp-rallies/${String(rally.id)}`)).ok()).toBe(true)
  }
})

/**
 * Staff make a stamp rally with a stamp and a prize on the admin page, then edit it and
 * add a second prize. Both saves go from the form to the server, which refuses a body
 * holding anything its schema doesn't.
 */
test('staff make a stamp rally with a prize, then add another', async ({ admin, staff }) => {
  await admin.goto('/admin/festival/stamp-rally')

  await admin.getByRole('button', { name: 'New Stamp Rally' }).click()
  await admin.getByRole('textbox', { name: 'Title' }).fill(RALLY)
  await admin.getByRole('button', { name: 'Add Food Stamp' }).click()
  await admin.getByRole('textbox', { name: 'Password' }).fill('moon')
  // Placed from the keyboard, as well as by dragging it.
  const fromLeft = admin.getByRole('spinbutton', { name: 'From Left (%)' })
  await fromLeft.fill('30')
  await fromLeft.press('Tab')
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Add Prize' }).click()
  await admin.getByRole('textbox', { name: 'Prize Name' }).fill('Paper Lantern')
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Save Stamp Rally' }).click()
  await expect(toast(admin, 'Stamp rally created')).toBeVisible()

  // Edited from its row, which carries neither its stamps nor its prizes.
  await admin.getByRole('button', { name: `Edit ${RALLY}`, exact: true }).click()
  await admin.getByRole('button', { name: 'Add Prize' }).click()
  await admin.getByRole('textbox', { name: 'Prize Name' }).fill('Festival Fan')
  await admin.getByRole('switch', { name: 'Requires all stamps' }).click()
  await admin.getByRole('button', { name: 'Save Stamp Rally' }).click()
  await expect(toast(admin, 'Stamp rally updated')).toBeVisible()

  const list = (await (await staff.get('/api/v1/stamp-rallies')).json()) as RallyList
  const id = list.stampRallies.find((r) => r.title === RALLY)!.id
  const { stampRally } = (await (
    await staff.get(`/api/v1/stamp-rallies/${String(id)}`)
  ).json()) as RallyDetail
  expect(stampRally.stamps.map((s) => [s.password, s.placement.x])).toEqual([['moon', 30]])
  expect(stampRally.prizes.map((p) => [p.name, p.requiresAllStamps])).toEqual([
    ['Paper Lantern', false],
    ['Festival Fan', true],
  ])
})

test.describe('a rally under way', () => {
  test.beforeEach(async ({ staff }) => {
    const placement = { x: 5, y: 10, width: 18, height: 26, rotation: 0 }
    const made = await staff.post('/api/v1/stamp-rallies', {
      data: {
        title: RALLY,
        details: '',
        cardImage: '',
        notStampedImage: '',
        redeemInstructions: '',
        redeemImage: '',
        publicSignup: true,
        completionMode: 'all',
        requiredFood: 0,
        requiredGame: 0,
        stamps: ['moon', 'fox'].map((password, i) => ({
          id: 0,
          password,
          image: '',
          stampType: 'food',
          paused: false,
          placement: { ...placement, x: 5 + i * 30 },
        })),
        prizes: [{ name: 'Paper Lantern', image: '', placement: { ...placement, y: 60 } }],
      },
    })
    expect(made.ok(), await made.text()).toBe(true)
    const { id } = (await made.json()) as { id: number }
    const card = await staff.post(`/api/v1/stamp-rallies/${String(id)}/cards`, {
      data: { participantName: 'Tara Moon', world: 'Balmung' },
    })
    expect(card.ok(), await card.text()).toBe(true)
  })

  test('has its stalls paused from the list, every screen passing axe at AAA', async ({
    admin,
  }) => {
    await admin.goto('/admin/festival/stamp-rally')
    await expect(rallyRow(admin)).toBeVisible()
    expect(await axeAAA(admin)).toEqual([])

    await admin.getByRole('button', { name: `open ${RALLY}'s stalls` }).click()
    const dialog = admin.getByRole('dialog', { name: `Stalls: ${RALLY}` })
    await dialog.getByRole('switch').first().click()
    await expect(dialog.getByRole('switch').first()).not.toBeChecked()
    expect(await axeAAA(admin)).toEqual([])
    await admin.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(admin.getByText('1 of 2 open')).toBeVisible()

    await rallyRow(admin).click()
    await expect(admin.getByRole('table', { name: 'Prizes' })).toContainText('Paper Lantern')
    expect(await axeAAA(admin)).toEqual([])
    await admin.getByRole('button', { name: 'Cards (1)' }).click()
    await expect(admin.getByRole('table', { name: 'Cards' })).toContainText('Tara Moon')
    expect(await axeAAA(admin)).toEqual([])
  })

  for (const width of [1280, 390]) {
    test(`keeps Save on screen, and nothing past the edge, at ${String(width)} px`, async ({
      admin,
    }) => {
      const fits = () =>
        admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      await admin.setViewportSize({ width, height: 800 })
      await admin.goto('/admin/festival/stamp-rally')
      await expect(rallyRow(admin)).toBeVisible()
      expect(await fits()).toBe(true)
      await rallyRow(admin).click()
      await expect(admin.getByRole('table', { name: 'Prizes' })).toBeVisible()
      expect(await fits()).toBe(true)

      await admin.getByRole('button', { name: 'Edit', exact: true }).click()
      await admin.getByRole('button', { name: 'Add Game Stamp' }).click()
      const save = admin.getByRole('button', { name: 'Save Stamp Rally' })
      await expect(save).toBeInViewport({ ratio: 1 })
      await admin.getByRole('heading', { name: 'Redeeming' }).scrollIntoViewIfNeeded()
      await expect(save).toBeInViewport({ ratio: 1 })
      expect(await fits()).toBe(true)
    })
  }
})
