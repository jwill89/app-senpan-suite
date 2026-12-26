import { axeAAA, expect, test, toast } from './fixtures.ts'
import { PICTURE } from './pictures.ts'

const FESTIVAL = 'Festival of Wishes'
const BOARD = 'Wishes Under the Gate'

interface MapList {
  maps: { id: number; title: string }[]
}

// The board goes with its festival, and so does whatever a failed try left behind.
test.afterEach(async ({ staff }) => {
  const { maps } = (await (await staff.get('/api/v1/festival-maps')).json()) as MapList
  for (const map of maps.filter((m) => m.title === FESTIVAL)) {
    expect((await staff.delete(`/api/v1/festival-maps/${String(map.id)}`)).ok()).toBe(true)
  }
})

test('staff make a plaque board, and mark its artist away, every screen passing axe at AAA', async ({
  admin,
  staff,
}) => {
  const map = await staff.post('/api/v1/festival-maps', {
    data: {
      title: FESTIVAL,
      description: '',
      slug: '',
      mapImage: '',
      times: [],
      stalls: [],
    },
  })
  expect(map.ok(), await map.text()).toBe(true)

  await admin.goto('/admin/festival/ema')
  await admin.getByRole('button', { name: 'New Board' }).click()
  // The title starts filled in. Save says what is missing, and goes to the first.
  await admin.getByRole('button', { name: 'Save Board' }).click()
  await expect(admin.getByRole('combobox', { name: 'Festival' })).toBeFocused()
  expect(await axeAAA(admin)).toEqual([])

  await admin.getByRole('textbox', { name: 'Title' }).fill(BOARD)
  await admin.getByRole('combobox', { name: 'Festival' }).click()
  await admin.getByRole('option', { name: FESTIVAL }).click()
  await admin.locator('input[type=file]').setInputFiles(PICTURE)
  await admin.getByRole('button', { name: `Use ${PICTURE.name}` }).click()
  await admin.getByRole('switch', { name: 'Ask the artist to make it' }).setChecked(true)
  await admin.getByRole('textbox', { name: 'Artist' }).fill('Tara')
  await admin
    .getByRole('textbox', { name: 'Discord Webhook' })
    .fill('https://discord.com/api/webhooks/1234567890/abcdefghijklmnop')
  for (const [group, day] of [
    ['Starts', '1'],
    ['Ends', '2'],
  ] as const) {
    const date = admin.getByRole('group', { name: group, exact: true }).first()
    await date.getByRole('spinbutton').first().click()
    // Each part moves on to the next as it fills.
    await admin.keyboard.type(`020${day}20301200`)
    await admin.keyboard.type('p')
  }
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Save Board' }).click()
  await expect(toast(admin, 'Plaque board created')).toBeVisible()
  expect(await axeAAA(admin)).toEqual([])

  await admin.getByRole('button', { name: BOARD, exact: true }).click()
  await admin.getByRole('switch', { name: 'Tara is away' }).click()
  await expect(admin.getByRole('switch', { name: 'Tara is away' })).toBeChecked()
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(admin.getByRole('row', { name: new RegExp(BOARD) })).toContainText('away')
})
