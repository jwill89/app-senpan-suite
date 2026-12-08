import { axeViolations } from '@jwill89/test-a11y'
import { expect, test, title } from './fixtures.ts'
import { STAFF } from './env.ts'

/**
 * The MCDF library's two pages as a server without the Microsoft app has them: the run's
 * server has a seal key but no OneDrive, so the staff page says why nothing reaches the
 * library and offers nothing that would. An upload goes through OneDrive alone, so no
 * upload is sent here; the store and page specs cover the piece loop.
 */
test('the MCDF Library page says OneDrive isn’t set up, and passes axe', async ({ page }) => {
  expect((await page.request.post('/api/v1/auth/login', { data: STAFF })).ok()).toBe(true)
  await page.goto('/admin/atelier/mcdf')
  await expect(page.getByRole('heading', { name: title('MCDF Library') })).toBeVisible()
  await expect(page.getByText('The server lacks the Microsoft app')).toBeVisible()
  await expect(page.getByText('No folders yet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'New Folder' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Connect' })).toHaveCount(0)
  expect(await axeViolations(page)).toEqual([])
})

test('the upload page says it opens from its link, and passes axe', async ({ page }) => {
  await page.goto('/mcdf-upload/1')
  await expect(page.getByRole('heading', { name: title('Send an MCDF') })).toBeVisible()
  await expect(page.getByText('This upload page opens from its link.')).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})
