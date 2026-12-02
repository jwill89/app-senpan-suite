import { expect, test } from './fixtures.ts'
import { STAFF } from './env.ts'

const RALLY = 'Lantern Stamp Rally'

interface RallyList {
  stampRallies: { id: number; title: string }[]
}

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
test('staff make a stamp rally with a prize, then add another', async ({ page, staff }) => {
  expect((await page.request.post('/api/v1/auth/login', { data: STAFF })).ok()).toBe(true)
  await page.goto('/admin/festival/stamp-rally')

  await page.getByRole('button', { name: 'New Stamp Rally' }).click()
  await page.getByLabel('Stamp rally title').fill(RALLY)
  await page.getByRole('button', { name: 'Add Food Stamp' }).click()
  await page.getByLabel('Stamp password').fill('moon')
  await page.getByRole('button', { name: 'Add Prize' }).click()
  await page.getByLabel('Prize name').fill('Paper Lantern')
  await page.getByRole('button', { name: 'Save Stamp Rally' }).click()
  await expect(page.getByText('Stamp rally created')).toBeVisible()

  await page.getByRole('heading', { name: RALLY, exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Add Prize' }).click()
  await page.getByLabel('Prize name').fill('Festival Fan')
  await page.getByLabel('Requires all stamps').check()
  await page.getByRole('button', { name: 'Save Stamp Rally' }).click()
  await expect(page.getByText('Stamp rally updated')).toBeVisible()

  const list = (await (await staff.get('/api/v1/stamp-rallies')).json()) as RallyList
  const id = list.stampRallies.find((r) => r.title === RALLY)!.id
  const { stampRally } = (await (
    await staff.get(`/api/v1/stamp-rallies/${String(id)}`)
  ).json()) as {
    stampRally: {
      stamps: { password: string }[]
      prizes: { name: string; requiresAllStamps: boolean }[]
    }
  }
  expect(stampRally.stamps.map((s) => s.password)).toEqual(['moon'])
  expect(stampRally.prizes.map((p) => [p.name, p.requiresAllStamps])).toEqual([
    ['Paper Lantern', false],
    ['Festival Fan', true],
  ])
})
