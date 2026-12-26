import { axeViolations } from '@jwill89/test-a11y'
import type { Page } from '@playwright/test'
import { expect, test, title, type Bingo } from './fixtures.ts'

/**
 * The key flow, as a player meets a bingo night: they type the board ID staff gave them
 * on the front page and join; the caller draws until a number on their card comes up,
 * and each one reaches the board live; they stamp it, and the stamp outlasts a full
 * reload. It needs the board API, the board's live event stream and the browser's own
 * stamp store to work end to end.
 */
test('a player joins with their board ID, follows the calls and stamps one', async ({
  page,
  bingo,
}) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Board ID' }).fill(bingo.cardId)
  await page.getByRole('button', { name: 'Join', exact: true }).click()

  await expect(page.getByRole('heading', { name: title(`Board ${bingo.cardId}`) })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Connection status: Live' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Called Numbers (0 / 75)', exact: true }),
  ).toBeVisible()

  // The caller draws on the admin Game page; the board hears each draw on its stream.
  const onCard = new Set(bingo.board.flat())
  let calls = 0
  let called = 0
  do {
    called = await bingo.draw()
    calls += 1
  } while (!onCard.has(called))
  await expect(
    page.getByRole('heading', { name: `Called Numbers (${String(calls)} / 75)`, exact: true }),
  ).toBeVisible()

  const cell = page.getByRole('button', { name: String(called), exact: true })
  await expect(cell).toHaveAttribute('aria-pressed', 'false')
  await cell.click()
  await expect(cell).toHaveAttribute('aria-pressed', 'true')
  expect(await axeViolations(page)).toEqual([])

  // A full load: the stamps are the browser's to keep, and the calls the server's.
  await page.reload()
  await expect(
    page.getByRole('heading', { name: `Called Numbers (${String(calls)} / 75)`, exact: true }),
  ).toBeVisible()
  await expect(cell).toHaveAttribute('aria-pressed', 'true')
})

/** Draws until a number on the card comes up, and returns it. */
async function drawOnCard(bingo: Bingo): Promise<number> {
  const onCard = new Set(bingo.board.flat())
  let called = 0
  do {
    called = await bingo.draw()
  } while (!onCard.has(called))
  return called
}

/** Keeps, from each load of the page on, every step of a hint's pulse and the square it is on. */
async function watchHints(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = []
    Object.assign(window, { hintsSeen: seen })
    for (const type of ['animationstart', 'animationiteration', 'animationend'] as const) {
      document.addEventListener(type, (e) => {
        if (e.animationName.startsWith('called-hint')) {
          seen.push(`${type} ${(e.target as HTMLElement).textContent.trim()}`)
        }
      })
    }
  })
  return () => page.evaluate(() => (window as unknown as { hintsSeen: string[] }).hintsSeen)
}

/**
 * The hint: the square of a number called while the player watches pulses twice and is left for
 * them to stamp. A board joined with numbers already called lights none of them, and neither
 * does one whose staff have turned hints off.
 */
test('a called number pulses its square twice, and only while the player watches', async ({
  page,
  bingo,
  staff,
}) => {
  const hints = await watchHints(page)
  await drawOnCard(bingo)
  await drawOnCard(bingo)

  await page.goto(`/play/${bingo.cardId}`)
  await expect(page.getByRole('status', { name: 'Connection status: Live' })).toBeVisible()
  const called = String(await drawOnCard(bingo))
  await expect
    .poll(hints)
    .toEqual([`animationstart ${called}`, `animationiteration ${called}`, `animationend ${called}`])
  const cell = page.getByRole('button', { name: called, exact: true })
  await expect(cell).toHaveAttribute('aria-pressed', 'false')
  await expect(cell).not.toHaveClass(/is-hinted/)

  // The same for a player who asked for less motion: lit once, still, and not pulsed.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await expect(page.getByRole('status', { name: 'Connection status: Live' })).toBeVisible()
  const still = String(await drawOnCard(bingo))
  await expect.poll(hints).toEqual([`animationstart ${still}`, `animationend ${still}`])
  await page.emulateMedia({ reducedMotion: null })

  const { uploadedFonts: _, ...settings } = (await (
    await staff.get('/api/v1/settings')
  ).json()) as Record<string, unknown>
  const save = async (disableBingoHints: boolean) => {
    const saved = await staff.put('/api/v1/settings', {
      data: { ...settings, updatedAt: undefined, disableBingoHints },
    })
    expect(saved.ok()).toBe(true)
  }
  await save(true)
  try {
    await page.reload()
    await expect(page.getByRole('status', { name: 'Connection status: Live' })).toBeVisible()
    const quiet = String(await drawOnCard(bingo))
    // The page has heard the call once the square's number is lit in the list beside the board.
    await expect(
      page.locator('.called-numbers__num-cell.is-called', {
        hasText: new RegExp(`^\\s*${quiet}\\s*$`),
      }),
    ).toBeVisible()
    expect(await hints()).toEqual([])
  } finally {
    await save(false)
  }
})
