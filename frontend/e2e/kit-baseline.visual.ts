import type { Locator, Page } from '@playwright/test'
import { expect, test, title } from './fixtures.ts'

/**
 * Pictures of the screens the move onto the component kit touches, on the built-in theme,
 * for comparing before and after (plans/kit-rollout.md): step 4 should change nothing on
 * screen, and axe and role checks pass whatever a page looks like. Run by
 * playwright.visual.config.ts alone, never by `npm run test:e2e` or CI; `task kit:screens`
 * compares with the baseline, and `task kit:screens -- --update-snapshots` takes it, from a
 * commit before the step being checked.
 *
 * Every picture is of data made here with fixed names, numbers and card ids, on the run's
 * fresh database, and every timestamp the API answers with is drawn as one fixed time, so
 * two runs on one machine draw alike. The app's and the plugin's versions, which change
 * with a release, are masked.
 */

/** Three approved personal cards, with the ids and numbers they asked for. */
const CARDS = ['KITAAA', 'KITBBB', 'KITCCC']
const PLAYER = 'Mochi Teacup'
const PATTERN = 'Middle Row'
const THEME = 'Paper Lantern'

/** A legal board, column B holding 1-15 and so on, shifted by `k` within each column. */
function board(k: number): number[][] {
  return [0, 1, 2, 3, 4].map((row) =>
    [0, 1, 2, 3, 4].map((col) => (row === 2 && col === 2 ? 0 : col * 15 + row + 1 + k)),
  )
}

/**
 * Waits for the page's web fonts, the header font Google serves through the app among them,
 * then compares the whole page with its baseline. A font that never arrived fails here, not
 * as a picture that differs for no visible reason.
 */
async function shot(page: Page, name: string, ready: Locator): Promise<void> {
  await expect(ready.first()).toBeVisible()
  await page.mouse.move(0, 0)
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.fonts].some(
          (f) => f.family.replace(/["']/g, '') === 'Arapey' && f.status === 'loaded',
        ),
      ),
    )
    .toBe(true)
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    // The sidebar's App and Plugin versions move with each release. By text, not role: an open
    // dialog makes the page behind it inert, which takes them out of the accessibility tree.
    // A pattern is tested against the raw text, the spaces around it included.
    mask: [page.getByText(/^\s*v\d+(\.\d+){2,3}\s*$/)],
  })
}

/** The one time every timestamp the API answers with is drawn at. */
const FIXED_TIME = '2026-12-01T18:00:00Z'
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

/** `value` with every RFC 3339 timestamp in it replaced by {@link FIXED_TIME}. */
function fixTimes(value: unknown): unknown {
  if (typeof value === 'string') {
    return TIMESTAMP.test(value) ? FIXED_TIME : value
  }
  if (Array.isArray(value)) {
    return value.map(fixTimes)
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fixTimes(v)]))
  }
  return value
}

// The server stamps what the run makes with the time it is made (a card's Created, an
// account's Last login), and a column that changes width moves the ones beside it, so the
// page reads every timestamp as one fixed time. The event streams are left alone.
test.beforeEach(async ({ page }) => {
  await page.route(/\/api\/v1\/(?!.*events)/, async (route) => {
    const response = await route.fetch()
    if (!(response.headers()['content-type'] ?? '').includes('json')) {
      await route.fulfill({ response })
      return
    }
    await route.fulfill({ response, json: fixTimes(await response.json()) })
  })
})

// A worker started again after a failure runs this again on the same database, so each is
// made only once.
test.beforeAll(async ({ staff }) => {
  const { cards } = (await (await staff.get('/api/v1/cards')).json()) as {
    cards: { id: string }[]
  }
  for (const [k, id] of CARDS.entries()) {
    if (cards.some((c) => c.id === id)) {
      continue
    }
    const asked = await staff.post('/api/v1/cards/request', {
      data: { characterName: PLAYER, world: 'Balmung', cardId: id, boardData: board(k * 5) },
    })
    expect(asked.ok(), await asked.text()).toBe(true)
    expect((await staff.post(`/api/v1/cards/${id}/approve`)).ok()).toBe(true)
  }
  const { patterns } = (await (await staff.get('/api/v1/patterns')).json()) as {
    patterns: { name: string }[]
  }
  if (!patterns.some((p) => p.name === PATTERN)) {
    const pattern = await staff.post('/api/v1/patterns', {
      data: {
        name: PATTERN,
        categoryId: 1,
        patternData: [0, 1, 2, 3, 4].map((row) => [0, 1, 2, 3, 4].map(() => row === 2)),
      },
    })
    expect(pattern.ok(), await pattern.text()).toBe(true)
  }
  const { styles } = (await (await staff.get('/api/v1/styles')).json()) as {
    styles: { name: string }[]
  }
  if (!styles.some((s) => s.name === THEME)) {
    const theme = await staff.post('/api/v1/styles', {
      data: { name: THEME, tokens: {}, isPublic: false, boardFlourish: '', numberFlourish: '' },
    })
    expect(theme.ok(), await theme.text()).toBe(true)
  }
})

test.describe('public pages', () => {
  // The raffle, lottery and booth fixtures each put a card of their own on the home page.
  test('home', async ({ page, raffle: _raffle, gilLottery: _lottery, gposeBooth: _booth }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Raffles' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Gpose Booth' })).toBeVisible()
    await shot(page, 'home', page.getByRole('heading', { name: 'Gil Lottery' }))
  })

  test('raffle', async ({ page, raffle }) => {
    await page.goto(`/raffles/${String(raffle.id)}`)
    await shot(page, 'raffle', page.getByRole('heading', { name: title(raffle.title) }))
  })

  test('gil lottery', async ({ page, gilLottery }) => {
    await page.goto(`/gil-lotteries/${String(gilLottery.id)}`)
    await shot(page, 'gil-lottery', page.getByRole('heading', { name: title(gilLottery.title) }))
  })

  test('gpose booth', async ({ page, gposeBooth }) => {
    await page.goto(`/gpose-booths/${String(gposeBooth.id)}`)
    await shot(page, 'gpose-booth', page.getByRole('heading', { name: title(gposeBooth.title) }))
  })

  test('sign-in', async ({ page }) => {
    await page.goto('/admin/login')
    await shot(page, 'sign-in', page.getByRole('heading', { name: title('Sign In') }))
  })
})

// Each signed in as the run's temporary admin (the admin fixture).
test.describe('admin', () => {
  test('new game', async ({ admin }) => {
    await admin.goto('/admin/bingo/game')
    await shot(admin, 'admin-new-game', admin.getByText(PATTERN))
  })

  test('manage cards', async ({ admin }) => {
    await admin.goto('/admin/bingo/cards')
    await shot(admin, 'admin-cards', admin.getByText(CARDS[0] ?? ''))
  })

  test('patterns', async ({ admin }) => {
    await admin.goto('/admin/bingo/patterns')
    await shot(
      admin,
      'admin-patterns',
      admin.getByRole('button', { name: `Rename pattern ${PATTERN}` }),
    )
  })

  test('raffles', async ({ admin, raffle }) => {
    await admin.goto('/admin/teahouse/raffles')
    await shot(admin, 'admin-raffles', admin.getByText(raffle.title))
  })

  test('raffle form', async ({ admin }) => {
    await admin.goto('/admin/teahouse/raffles')
    await admin.getByRole('button', { name: 'New Raffle' }).click()
    await shot(
      admin,
      'admin-raffle-form',
      admin.getByRole('heading', { name: title('New Raffle') }),
    )
  })

  test('announcement form', async ({ admin }) => {
    await admin.goto('/admin/teahouse/announcements')
    await admin.getByRole('button', { name: 'New Announcement' }).click()
    await shot(
      admin,
      'admin-announcement-form',
      admin.getByRole('textbox', { name: /^The announcement body/ }),
    )
  })

  test('theme editor', async ({ admin }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: /New Theme$/ }).click()
    await shot(admin, 'admin-theme-editor', admin.getByRole('textbox', { name: 'Theme name' }))
  })

  test('confirm', async ({ admin }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: THEME }).click()
    await admin.getByRole('button', { name: 'Delete', exact: true }).click()
    await shot(admin, 'admin-confirm', admin.getByText('Delete this theme?'))
  })

  test('settings', async ({ admin }) => {
    await admin.goto('/admin/system/settings')
    await shot(admin, 'admin-settings', admin.getByRole('heading', { name: 'Settings' }))
  })

  test('users', async ({ admin }) => {
    await admin.goto('/admin/system/users')
    await shot(admin, 'admin-users', admin.getByText('e2e-admin'))
  })

  test('password dialog', async ({ admin }) => {
    await admin.goto('/admin/bingo/cards')
    await admin.getByRole('button', { name: 'User Options' }).click()
    await admin.getByRole('button', { name: 'Change Password' }).click()
    await shot(admin, 'admin-password', admin.getByRole('dialog', { name: 'Change password' }))
  })
})

test('board', async ({ page, staff }) => {
  // Last, since a running game changes the Game page. No number is drawn: draws are random.
  const { patterns } = (await (await staff.get('/api/v1/patterns')).json()) as {
    patterns: { id: number; name: string }[]
  }
  const pattern = patterns.find((p) => p.name === PATTERN)
  const started = await staff.post('/api/v1/game/start', {
    data: { patternIds: [pattern?.id], replace: true },
  })
  expect(started.ok(), await started.text()).toBe(true)
  await page.goto(`/play/${CARDS[0] ?? ''}`)
  await expect(page.getByRole('status', { name: 'Connection status: Live' })).toBeVisible()
  await shot(page, 'board', page.getByRole('heading', { name: 'Called Numbers (0 / 75)' }))
})
