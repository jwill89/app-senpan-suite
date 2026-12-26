import { readFile } from 'node:fs/promises'
import { axeViolations } from '@jwill89/test-a11y'
import { axeAAA, expect, pick, test, title, toast } from './fixtures.ts'
import { STAFF } from './env.ts'

const FORM = 'Commission Request'

interface FormList {
  forms: { id: number; title: string }[] | null
}

// Whatever a failed try left behind too, so a retry starts without it.
test.afterEach(async ({ staff }) => {
  const list = (await (await staff.get('/api/v1/forms')).json()) as FormList
  for (const form of (list.forms ?? []).filter((f) => f.title === FORM)) {
    expect((await staff.delete(`/api/v1/forms/${String(form.id)}`)).ok()).toBe(true)
  }
})

/**
 * Staff build a form whose second question shows only on one answer to the first, open
 * it and make its link. A visitor opens the link and answers it both ways, and staff see
 * both responses and export them as CSV and as an Excel workbook.
 */
test('a form with a condition, answered both ways, then exported', async ({ page, browser }) => {
  expect((await page.request.post('/api/v1/auth/login', { data: STAFF })).ok()).toBe(true)
  await page.goto('/admin/atelier/forms')

  // -- Staff build it ----------------------------------------------------------------
  await page.getByRole('button', { name: 'New Form' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Title' }).fill(FORM)
  await page.getByRole('button', { name: 'Make Form' }).click()
  await expect(toast(page, 'Form made')).toBeVisible()

  await pick(page.getByLabel('Type of the new question'), 'Single choice')
  await page.getByRole('button', { name: 'Add Question' }).click()
  await page.getByLabel('Question', { exact: true }).fill('Have you commissioned us before?')
  await page.getByLabel('Option 1', { exact: true }).fill('Yes')
  await page.getByLabel('Option 2', { exact: true }).fill('No')
  await page.getByLabel('Required', { exact: true }).check()
  await page.getByRole('button', { name: /^1\. Have you commissioned us before\?/ }).click()

  await pick(page.getByLabel('Type of the new question'), 'Short text')
  await page.getByRole('button', { name: 'Add Question' }).click()
  await page.getByLabel('Question', { exact: true }).fill('Who drew it?')
  // The condition starts on the question above, at its first option: Yes.
  await page.getByRole('button', { name: 'Show this question only when...' }).click()
  await expect(page.getByLabel('Rule 1: value')).toHaveText('Yes')
  await page.getByRole('button', { name: 'Save Questions' }).click()
  await expect(toast(page, 'Questions saved')).toBeVisible()

  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(toast(page, 'Form opened')).toBeVisible()
  await page.getByRole('button', { name: 'Make Link' }).click()
  const link = await page.getByRole('textbox', { name: 'Link', exact: true }).inputValue()
  expect(link).toMatch(/\/f\/[\w-]{43}$/)

  // -- A visitor answers it, both ways ------------------------------------------------
  const visitor = await browser.newContext()
  const form = await visitor.newPage()
  await form.goto(link)
  await expect(form).toHaveURL(/\/forms\/\d+$/)
  await expect(form.getByRole('heading', { name: title(FORM) })).toBeVisible()
  await expect(form.getByRole('radio', { name: 'Yes' })).toBeVisible()
  await expect(form.getByLabel('Who drew it?')).toBeHidden()
  expect(await axeViolations(form)).toEqual([])

  await form.getByRole('radio', { name: 'Yes' }).check()
  await form.getByLabel('Who drew it?').fill('Yao Shi')
  expect(await axeViolations(form)).toEqual([])
  await form.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(form.getByRole('heading', { name: 'Response Sent' })).toBeVisible()
  expect(await axeViolations(form)).toEqual([])

  await form.getByRole('button', { name: 'Send another response' }).click()
  await form.getByRole('radio', { name: 'Yes' }).check()
  await form.getByLabel('Who drew it?').fill('Answered, then hidden')
  await form.getByRole('radio', { name: 'No' }).check()
  await expect(form.getByLabel('Who drew it?')).toBeHidden()
  await form.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(form.getByRole('heading', { name: 'Response Sent' })).toBeVisible()
  await visitor.close()

  // -- Staff see the responses and export them ----------------------------------------
  await page.getByRole('tab', { name: /^Responses/ }).click()
  const rows = page.getByRole('table').getByRole('row')
  await expect(rows.filter({ hasText: 'Yao Shi' })).toHaveCount(1)
  await expect(
    rows.filter({ has: page.getByRole('cell', { name: 'No', exact: true }) }),
  ).toHaveCount(1)
  await expect(page.getByText('Answered, then hidden')).toHaveCount(0)

  const csvDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const csv = await csvDownload
  expect(csv.suggestedFilename()).toMatch(/\.csv$/)
  const text = await readFile(await csv.path(), 'utf8')
  expect(text).toContain('Have you commissioned us before?,Who drew it?')
  expect(text).toContain(',Yes,Yao Shi')
  expect(text).toMatch(/,No,\r\n/)
  expect(text).not.toContain('Answered, then hidden')

  const xlsxDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export Excel' }).click()
  const xlsx = await xlsxDownload
  expect(xlsx.suggestedFilename()).toMatch(/\.xlsx$/)
  const workbook = await readFile(await xlsx.path())
  // A workbook is a zip archive.
  expect(workbook.subarray(0, 2).toString('latin1')).toBe('PK')

  // A response opens from its date.
  await rows.filter({ hasText: 'Yao Shi' }).getByRole('button').click()
  await expect(page.getByRole('dialog')).toContainText('Yao Shi')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click()
  expect(await axeAAA(page)).toEqual([])

  // -- The settings, then the list ----------------------------------------------------
  await page.getByRole('tab', { name: 'Settings' }).click()
  await page.getByRole('spinbutton', { name: 'Most Responses' }).fill('2')
  expect(await axeAAA(page)).toEqual([])
  await page.getByRole('button', { name: 'Save Settings' }).click()
  await expect(toast(page, 'Settings saved')).toBeVisible()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  const listed = page.getByRole('row', { name: new RegExp(FORM) })
  await expect(listed).toContainText('2 of 2')
  await expect(listed).toContainText('Full')
  expect(await axeAAA(page)).toEqual([])
})

test('a form is built on a phone with nothing past the edge', async ({ admin, staff }) => {
  const form = (await (await staff.post('/api/v1/forms', { data: { title: FORM } })).json()) as {
    id: number
  }
  expect(form.id).toBeGreaterThan(0)
  await admin.setViewportSize({ width: 390, height: 800 })
  await admin.goto('/admin/atelier/forms')
  await admin.getByRole('button', { name: FORM, exact: true }).click()
  await admin.getByRole('button', { name: 'Add Question' }).click()
  await admin.getByLabel('Question', { exact: true }).fill('Have you commissioned us before?')
  // The question's name keeps the width to be read across, not down.
  const name = admin.getByRole('button', { name: /^1\. Have you commissioned us before\?/ })
  expect((await name.boundingBox())?.width).toBeGreaterThan(200)
  expect(
    await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true)
})
