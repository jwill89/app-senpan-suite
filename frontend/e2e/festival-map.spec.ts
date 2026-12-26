import { axeAAA, expect, test, toast } from './fixtures.ts'
import { PICTURE } from './pictures.ts'

const FESTIVAL = 'Moonrise Festival'
const AFFILIATE = 'The Porcelain Fox'

interface MapList {
  maps: { id: number; title: string }[]
}
interface AffiliateList {
  affiliates: { id: number; name: string }[]
}

// Whatever a failed try left behind too, so a retry starts without it.
test.afterEach(async ({ staff }) => {
  const { maps } = (await (await staff.get('/api/v1/festival-maps')).json()) as MapList
  for (const map of maps.filter((m) => m.title.startsWith(FESTIVAL))) {
    expect((await staff.delete(`/api/v1/festival-maps/${String(map.id)}`)).ok()).toBe(true)
  }
  const { affiliates } = (await (await staff.get('/api/v1/affiliates')).json()) as AffiliateList
  for (const one of affiliates.filter((a) => a.name === AFFILIATE)) {
    expect((await staff.delete(`/api/v1/affiliates/${String(one.id)}`)).ok()).toBe(true)
  }
})

test('staff make a festival map and publish it from the list, every screen passing axe at AAA', async ({
  admin,
  staff,
}) => {
  const made = await staff.post('/api/v1/affiliates', {
    data: {
      name: AFFILIATE,
      subtitle: '',
      owners: [],
      location: '',
      timezone: 'America/New_York',
      hours: [],
      details: '',
      embedColor: '',
      discordLink: '',
      carrdLink: '',
      logo: '',
      screenshot: '',
    },
  })
  expect(made.ok(), await made.text()).toBe(true)

  await admin.goto('/admin/festival/map')
  await admin.getByRole('button', { name: 'New Map' }).click()
  await admin.getByRole('textbox', { name: 'Title' }).fill(FESTIVAL)
  await admin.locator('input[type=file]').setInputFiles(PICTURE)
  await admin.getByRole('button', { name: `Use ${PICTURE.name}` }).click()
  const starts = admin.getByRole('group', { name: 'Starts', exact: true }).first()
  await starts.getByRole('spinbutton').first().click()
  await admin.keyboard.type('020120301200')
  await admin.keyboard.type('p')
  await admin.getByRole('button', { name: 'Add Other' }).click()
  // White, the color of its label, is too pale on what an "Other" is colored until a color is
  // picked (AGENTS.md, Not yet meeting the standards).
  await admin.getByRole('button', { name: /^Color/ }).click()
  await admin.getByRole('textbox', { name: 'Hex' }).fill('#4a2b3b')
  await admin.keyboard.press('Escape')
  await admin.getByRole('combobox', { name: 'Affiliate' }).click()
  await admin.getByRole('option', { name: AFFILIATE }).click()
  // A stall hiding its affiliate is called by its title.
  await admin.getByRole('switch', { name: 'Hide the affiliate' }).click()
  await admin.getByRole('textbox', { name: 'Title' }).last().fill('Front Desk')
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Save Map' }).click()
  await expect(toast(admin, 'Festival map created')).toBeVisible()
  expect(await axeAAA(admin)).toEqual([])

  const row = admin.getByRole('row', { name: new RegExp(FESTIVAL) })
  await expect(row).toContainText('In progress')
  await admin.getByRole('button', { name: `Publish ${FESTIVAL}`, exact: true }).click()
  await expect(row).toContainText('Published')

  // A copy keeps the stalls, which its row never carried.
  await admin.getByRole('button', { name: `Duplicate ${FESTIVAL}`, exact: true }).click()
  await expect(admin.getByRole('textbox', { name: 'Title' })).toHaveValue(`${FESTIVAL} (Copy)`)
  await expect(admin.getByRole('heading', { name: 'Stalls (1)' })).toBeVisible()
  await admin.getByRole('button', { name: 'Cancel' }).click()

  await admin.getByRole('button', { name: FESTIVAL, exact: true }).click()
  await expect(admin.getByRole('textbox', { name: 'Embed Code' })).toHaveValue(/<iframe/)
  await expect(admin.getByRole('table', { name: /^Stalls/ })).toContainText('Front Desk')
  expect(await axeAAA(admin)).toEqual([])
})
