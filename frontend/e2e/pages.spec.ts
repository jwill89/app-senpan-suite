import type { Page } from '@playwright/test'
import { axeViolations } from '@jwill89/test-a11y'
import { PLAYER, expect, pick, test, title } from './fixtures.ts'

/**
 * The public pages, each opened by its own address: it shows its heading and what the
 * server sent for it, then passes axe at WCAG 2.2 AA with its best practices. Everything
 * is found by role and name, never by a class, so the suite holds whatever the markup
 * is built from.
 */
const pages: { path: string; heading: string; shows: (page: Page) => Promise<void> }[] = [
  {
    // The logo is the front page's heading, named by the app title.
    path: '/',
    heading: 'Senpan App Suite',
    shows: async (page) => {
      await expect(page.getByRole('heading', { name: 'Join Bingo' })).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Board ID' })).toBeVisible()
    },
  },
  {
    path: '/card-requests',
    heading: 'Personal Card Request',
    shows: (page) =>
      expect(page.getByRole('spinbutton', { name: 'Column B, row 1' })).toBeVisible(),
  },
  {
    // A new install has published no map; the page says so.
    path: '/festival-maps',
    heading: 'Festival Maps',
    shows: (page) =>
      expect(page.getByText('No festival maps are published right now.')).toBeVisible(),
  },
  {
    path: '/stamp-rallies',
    heading: 'Stamp Rallies',
    shows: (page) =>
      expect(page.getByRole('link', { name: /find my links/i }).first()).toBeVisible(),
  },
  {
    path: '/stamp-lookup',
    heading: 'Find My Links',
    shows: (page) => expect(page.getByRole('textbox', { name: 'Character Name' })).toBeVisible(),
  },
  {
    path: '/admin/login',
    heading: 'Sign In',
    shows: (page) => expect(page.getByLabel('Username')).toBeVisible(),
  },
]

// The order the page meets the layers in is their order, and how the build splits the styles into
// files decides that. The other way round, a rule for a bare element restyles the kit.
test('the element rules sit in a layer under the component kit’s', async ({ page }) => {
  await page.goto('/')
  const layers = await page.evaluate(() => [
    ...new Set(
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .flatMap((rule) =>
          rule instanceof CSSLayerStatementRule
            ? [...rule.nameList]
            : rule instanceof CSSLayerBlockRule
              ? [rule.name]
              : [],
        ),
    ),
  ])
  expect(layers).toEqual(['base', 'kit'])
})

for (const { path, heading, shows } of pages) {
  test(`${path} loads and passes axe`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: title(heading) })).toBeVisible()
    await shows(page)
    expect(await axeViolations(page)).toEqual([])
  })
}

test('/raffles lists the open raffle and passes axe', async ({ page, raffle }) => {
  await page.goto('/raffles')
  await expect(page.getByRole('heading', { name: title('Raffles') })).toBeVisible()
  await expect(page.getByRole('heading', { name: title(raffle.title) })).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})

test('/raffles/:id shows the raffle and its sign-up form, and passes axe', async ({
  page,
  raffle,
}) => {
  await page.goto(`/raffles/${String(raffle.id)}`)
  await expect(page.getByRole('heading', { name: title(raffle.title) })).toBeVisible()
  await expect(page.getByText(raffle.description)).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Character Name', exact: true })).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})

test('/play/:cardId shows the board and passes axe', async ({ page, bingo }) => {
  await page.goto(`/play/${bingo.cardId}`)
  await expect(page.getByRole('heading', { name: title(`Board ${bingo.cardId}`) })).toBeVisible()
  await expect(page.getByText(PLAYER)).toBeVisible()
  await expect(page.getByRole('status', { name: 'Connection status: Live' })).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})

test('/gil-lotteries lists the running lottery and passes axe', async ({ page, gilLottery }) => {
  await page.goto('/gil-lotteries')
  await expect(page.getByRole('heading', { name: title('Gil Lotteries') })).toBeVisible()
  await expect(page.getByRole('heading', { name: gilLottery.title })).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})

test('/gil-lotteries/:id shows the pot, moves it live as payments land, and passes axe', async ({
  page,
  gilLottery,
}) => {
  await page.goto(`/gil-lotteries/${String(gilLottery.id)}`)
  await expect(page.getByRole('heading', { name: title(gilLottery.title) })).toBeVisible()
  const pot = page.getByRole('status').filter({ hasText: 'Pot' })
  await expect(pot).toContainText('100,000 gil')
  await expect(page.getByRole('button', { name: 'Enter this lottery' })).toBeVisible()
  expect(await axeViolations(page)).toEqual([])

  // Staff record a paid entry at the booth: the page's stream carries the new pot.
  await gilLottery.addPaidEntry(PLAYER, 2)
  await expect(pot).toContainText('120,000 gil')
  await expect(pot).toContainText('72,000 gil')
})

test('/gpose-booths/:id shows the booth, takes a sign-up, and passes axe', async ({
  page,
  gposeBooth,
}) => {
  await page.goto(`/gpose-booths/${String(gposeBooth.id)}`)
  // The page's title and the booth panel's both carry its name, one level apart.
  await expect(page.getByRole('heading', { level: 1, name: title(gposeBooth.title) })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: gposeBooth.title })).toBeVisible()
  await expect(page.getByText(gposeBooth.description)).toBeVisible()
  await expect(page.getByText('5 of 5 places left')).toBeVisible()
  expect(await axeViolations(page)).toEqual([])

  // Signed up, the visitor's place shows under a heading of its own, one level below.
  await page.getByRole('textbox', { name: 'Character name' }).fill(PLAYER)
  await pick(page.getByRole('combobox', { name: 'World' }), 'Balmung')
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(page.getByRole('heading', { level: 3, name: 'Your sign-ups' })).toBeVisible()
  await expect(page.getByText('#1 in line')).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})
