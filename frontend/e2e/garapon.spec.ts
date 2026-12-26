import { axeAAA, expect, pick, test, toast } from './fixtures.ts'

const GARAPON = 'Moonlit Garapon'

interface GaraponList {
  garapons: { id: number; title: string }[]
}

// Whatever a failed try left behind too, so a retry starts without it.
test.afterEach(async ({ staff }) => {
  const list = (await (await staff.get('/api/v1/garapons')).json()) as GaraponList
  for (const garapon of list.garapons.filter((g) => g.title === GARAPON)) {
    expect((await staff.delete(`/api/v1/garapons/${String(garapon.id)}`)).ok()).toBe(true)
  }
})

test('staff make a garapon and hand out a drawing link, every screen passing axe at AAA', async ({
  admin,
  staff,
}) => {
  await admin.goto('/admin/festival/garapon')
  await admin.getByRole('button', { name: 'New Garapon' }).click()
  await admin.getByRole('textbox', { name: 'Title' }).fill(GARAPON)
  await admin.getByRole('textbox', { name: 'Prize Name' }).fill('Golden Teapot')
  await admin.getByRole('button', { name: 'Add Prize' }).click()
  await admin.getByRole('textbox', { name: 'Prize Name' }).nth(1).fill('Tea Tin')
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Save Garapon' }).click()
  await expect(toast(admin, 'Garapon created')).toBeVisible()
  expect(await axeAAA(admin)).toEqual([])

  // The link is made without opening the garapon, and Back returns to the list.
  await admin.getByRole('button', { name: `Drawing Links ${GARAPON}` }).click()
  await admin.getByRole('textbox', { name: 'Character Name' }).fill('Tara Moon')
  await pick(admin.getByRole('combobox', { name: 'World' }), 'Balmung')
  await admin.getByRole('button', { name: 'Add Drawing Link' }).click()
  await expect(admin.getByRole('table', { name: 'Drawing links' })).toContainText(
    'Tara Moon @ Balmung',
  )
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Back', exact: true }).click()

  // Edited from its row, which carries no prizes, it keeps them all.
  await admin.getByRole('button', { name: `Edit ${GARAPON}`, exact: true }).click()
  await admin.getByRole('textbox', { name: 'Prize Name' }).nth(1).fill('Tea Caddy')
  await admin.getByRole('button', { name: 'Save Garapon' }).click()
  await expect(toast(admin, 'Garapon updated')).toBeVisible()
  await admin.getByRole('button', { name: GARAPON, exact: true }).click()
  const prizes = admin.getByRole('table', { name: 'Prizes' })
  await expect(prizes).toContainText('Golden Teapot')
  await expect(prizes).toContainText('Tea Caddy')
  expect(await axeAAA(admin)).toEqual([])

  const list = (await (await staff.get('/api/v1/garapons')).json()) as GaraponList
  expect(list.garapons.filter((g) => g.title === GARAPON)).toHaveLength(1)
})

for (const width of [1280, 390]) {
  test(`a garapon's form keeps Save on screen, and nothing past the edge, at ${String(width)} px`, async ({
    admin,
  }) => {
    await admin.setViewportSize({ width, height: 800 })
    await admin.goto('/admin/festival/garapon')
    await admin.getByRole('button', { name: 'New Garapon' }).click()
    for (let i = 0; i < 3; i++) {
      await admin.getByRole('button', { name: 'Add Prize' }).click()
    }
    await expect(admin.getByRole('button', { name: 'Save Garapon' })).toBeInViewport({ ratio: 1 })
    expect(
      await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
  })
}
