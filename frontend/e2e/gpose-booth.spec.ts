import { axeAAA, expect, test, toast } from './fixtures.ts'

const BOOTH = 'Lantern Portraits'
const TYPE = 'Duo by Lanternlight'

interface BoothList {
  booths: { id: number; title: string }[]
}
interface TypeList {
  types: { id: number; name: string }[]
}

// Whatever a failed try left behind too, so a retry starts without it.
test.afterEach(async ({ staff }) => {
  const { booths } = (await (await staff.get('/api/v1/gpose-booths')).json()) as BoothList
  for (const booth of booths.filter((b) => b.title === BOOTH)) {
    expect((await staff.delete(`/api/v1/gpose-booths/${String(booth.id)}`)).ok()).toBe(true)
  }
  const { types } = (await (await staff.get('/api/v1/gpose-types')).json()) as TypeList
  for (const type of types.filter((t) => t.name === TYPE)) {
    expect((await staff.delete(`/api/v1/gpose-types/${String(type.id)}`)).ok()).toBe(true)
  }
})

test('staff make a gpose booth and work it from the list, every screen passing axe at AAA', async ({
  admin,
  staff,
}) => {
  const made = await staff.post('/api/v1/gpose-types', { data: { name: TYPE } })
  expect(made.ok(), await made.text()).toBe(true)

  await admin.goto('/admin/festival/gpose')
  await admin.getByRole('button', { name: 'New Booth' }).click()
  await admin.getByRole('textbox', { name: 'Title' }).fill(BOOTH)
  await admin.getByRole('textbox', { name: 'Gposer Name' }).fill('Tara')
  await admin.getByRole('button', { name: 'Add Type' }).click()
  await admin.getByRole('menuitem', { name: TYPE }).click()
  await admin
    .getByRole('group', { name: TYPE })
    .getByRole('spinbutton', { name: 'Price (gil)' })
    .fill('500000')
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Save Booth' }).click()
  await expect(toast(admin, 'Booth created')).toBeVisible()
  expect(await axeAAA(admin)).toEqual([])

  // Edited from its row, which carries no types, it keeps them.
  await admin.getByRole('button', { name: `Edit ${BOOTH}`, exact: true }).click()
  await expect(admin.getByRole('group', { name: TYPE })).toBeVisible()
  await admin.getByRole('textbox', { name: 'Gposer Name' }).fill('Tara Moon')
  await admin.getByRole('button', { name: 'Save Booth' }).click()
  await expect(toast(admin, 'Booth saved')).toBeVisible()

  await admin.getByRole('button', { name: BOOTH, exact: true }).click()
  await admin.getByRole('switch', { name: 'Tara Moon is away' }).click()
  await expect(admin.getByRole('switch', { name: 'Tara Moon is away' })).toBeChecked()
  expect(await axeAAA(admin)).toEqual([])
  await admin.getByRole('button', { name: 'Back', exact: true }).click()

  // Closed and opened again without opening it.
  await admin.getByRole('button', { name: `Close ${BOOTH}`, exact: true }).click()
  await admin.getByRole('alertdialog').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(admin.getByRole('table', { name: 'Closed booths' })).toContainText(BOOTH)
  await admin.getByRole('button', { name: `Reopen ${BOOTH}`, exact: true }).click()
  await expect(admin.getByRole('table', { name: 'Current booths' })).toContainText(BOOTH)
})
