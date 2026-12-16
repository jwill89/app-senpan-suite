import type { APIRequestContext, Page } from '@playwright/test'
import { axeViolations, WCAG_22_AA } from '@jwill89/test-a11y'
import { expect, test, title } from './fixtures.ts'

/**
 * The admin screens the move onto the component kit changes most, signed in as the run's
 * temporary admin (fixtures.ts): a manager list with its search, sort and pages, a form with a
 * date and a time, the theme editor, a confirm and a dialog, and a list put in order. Each finds
 * everything by role and name, never by a class, so it holds as each piece moves onto the kit,
 * and each screen is held to axe at WCAG 2.2 AA and AAA.
 *
 * Where today's screen falls short (an axe finding, or something no key reaches), the check is
 * kept as a `test.fixme` that names the finding and the kit component that will fix it, so the
 * move turns it on. The component itself is left alone: the kit replaces it.
 */

/**
 * WCAG 2.2 A, AA and AAA, with axe's best practices: what an admin screen is held to. The
 * pointer is moved off the page's controls first, and their color transitions let finish, so axe
 * reads each color at rest, not halfway into a hover; a hover gets a check of its own.
 */
async function axeAAA(page: Page): Promise<string[]> {
  await page.mouse.move(0, 0)
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => !(a instanceof CSSTransition) || a.playState !== 'running'),
  )
  return axeViolations(page, { tags: [...WCAG_22_AA, 'wcag2aaa'] })
}

/** The body of a call, once it has succeeded. */
async function json<T>(call: ReturnType<APIRequestContext['get']>): Promise<T> {
  const answer = await call
  expect(answer.ok(), `${answer.url()}: ${await answer.text()}`).toBe(true)
  return (await answer.json()) as T
}

/** A 5x5 win pattern marking only `cells` (row, column). */
function grid(cells: [number, number][]): boolean[][] {
  return [0, 1, 2, 3, 4].map((row) =>
    [0, 1, 2, 3, 4].map((col) => cells.some(([r, c]) => r === row && c === col)),
  )
}

// -- A manager list: Manage Cards ----------------------------------------------------------

const GUEST = 'Ledger Guest'

interface CardList {
  cards: { id: string; playerName: string }[]
}

test.describe('Manage Cards', () => {
  test.beforeEach(async ({ staff }) => {
    // Twelve named cards, made out of order, so sorting by name has something to do.
    for (const n of [7, 2, 11, 5, 9, 1, 12, 4, 8, 3, 10, 6]) {
      const answer = await staff.post('/api/v1/cards', {
        data: { playerName: `${GUEST} ${String(n).padStart(2, '0')}` },
      })
      expect(answer.ok()).toBe(true)
    }
  })

  // Whatever a failed try left behind too, so a retry starts without it.
  test.afterEach(async ({ staff }) => {
    const { cards } = await json<CardList>(staff.get('/api/v1/cards'))
    for (const card of cards.filter((c) => c.playerName.startsWith(GUEST))) {
      expect((await staff.delete(`/api/v1/cards/${card.id}`)).ok()).toBe(true)
    }
  })

  test('are searched, sorted and paged, and pass axe at AAA', async ({ admin }) => {
    await admin.goto('/admin/bingo/cards')
    await expect(admin.getByRole('heading', { name: title('Manage Cards') })).toBeVisible()

    const table = admin.getByRole('table')
    const guests = table.getByRole('row').filter({ hasText: GUEST })
    await admin.getByRole('searchbox', { name: 'Search cards' }).fill(GUEST)
    await admin.getByRole('combobox', { name: 'Rows per page' }).selectOption('10')
    await expect(guests).toHaveCount(10)

    // A first click sorts a column ascending, a second descending.
    const player = admin.getByRole('columnheader', { name: /^Player/ })
    await player.click()
    await expect(guests.first()).toContainText(`${GUEST} 01`)
    await expect(guests.last()).toContainText(`${GUEST} 10`)

    await admin.getByRole('button', { name: /^Next/ }).click()
    await expect(guests).toHaveCount(2)
    await expect(guests.first()).toContainText(`${GUEST} 11`)
    await expect(guests.last()).toContainText(`${GUEST} 12`)
    await admin.getByRole('button', { name: /^Prev/ }).click()
    await expect(guests).toHaveCount(10)

    await player.click()
    await expect(guests.first()).toContainText(`${GUEST} 12`)

    // The search narrows the list to one card, which then fits on one page.
    await admin.getByRole('searchbox', { name: 'Search cards' }).fill(`${GUEST} 07`)
    await expect(guests).toHaveCount(1)
    await expect(admin.getByRole('button', { name: /^Next/ })).toHaveCount(0)
    expect(await axeAAA(admin)).toEqual([])
  })

  // Finding: DataTable's sortable headers sort on a click on the <th> alone. They hold no
  // button, so no key reaches them (WCAG 2.1.1), and they carry no aria-sort, so a screen reader
  // can't tell which way a column sorts. KitDataTable's sortable headings are buttons, with
  // aria-sort on the heading.
  test.fixme('sort from the keyboard, and their headings say how they sort', async ({ admin }) => {
    await admin.goto('/admin/bingo/cards')
    await admin.getByRole('searchbox', { name: 'Search cards' }).fill(GUEST)
    const player = admin.getByRole('columnheader', { name: /^Player/ })
    await expect(player).toHaveAttribute('aria-sort', 'none')

    await player.getByRole('button', { name: /^Player/ }).focus()
    await admin.keyboard.press('Enter')
    await expect(player).toHaveAttribute('aria-sort', 'ascending')
    const guests = admin.getByRole('table').getByRole('row').filter({ hasText: GUEST })
    await expect(guests.first()).toContainText(`${GUEST} 01`)

    await admin.keyboard.press('Enter')
    await expect(player).toHaveAttribute('aria-sort', 'descending')
    await expect(guests.first()).toContainText(`${GUEST} 12`)
  })
})

// -- A form with a date and a time: the raffle form -----------------------------------------

const RAFFLE = 'Moonlit Tea Raffle'

interface RaffleList {
  raffles: { id: number; title: string; availableFrom: string; availableTo: string }[]
}

test.describe('the raffle form', () => {
  // The admin types times on their own clock; the server keeps them in UTC. A zone that is not
  // UTC shows the conversion happen, both ways.
  test.use({ timezoneId: 'America/Chicago' })

  test.afterEach(async ({ staff }) => {
    const { raffles } = await json<RaffleList>(staff.get('/api/v1/raffles'))
    for (const raffle of raffles.filter((r) => r.title === RAFFLE)) {
      expect((await staff.delete(`/api/v1/raffles/${String(raffle.id)}`)).ok()).toBe(true)
    }
  })

  test('saves a date and time on the admin’s clock, shows it again, and passes axe at AAA', async ({
    admin,
    staff,
  }) => {
    await admin.goto('/admin/teahouse/raffles')
    await admin.getByRole('button', { name: 'New Raffle' }).click()
    await expect(admin.getByRole('heading', { name: title('New Raffle') })).toBeVisible()

    await admin.getByRole('textbox', { name: 'Raffle title' }).fill(RAFFLE)
    await admin.getByLabel('Available from').fill('2027-01-15T19:30')
    await admin.getByLabel('Available to').fill('2027-01-16T21:00')
    expect(await axeAAA(admin)).toEqual([])
    await admin.getByRole('button', { name: 'Save Raffle' }).click()
    await expect(admin.getByText('Raffle created')).toBeVisible()

    // 19:30 in Chicago in January is 01:30 the next day in UTC.
    const { raffles } = await json<RaffleList>(staff.get('/api/v1/raffles'))
    const saved = raffles.find((r) => r.title === RAFFLE)
    expect(saved?.availableFrom).toBe('2027-01-16T01:30:00Z')
    expect(saved?.availableTo).toBe('2027-01-17T03:00:00Z')

    // Opened again, the form shows the times as they were typed.
    await admin.getByRole('heading', { name: RAFFLE, exact: true }).click()
    await admin.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(admin.getByLabel('Available from')).toHaveValue('2027-01-15T19:30')
    await expect(admin.getByLabel('Available to')).toHaveValue('2027-01-16T21:00')
  })

  // Finding: a neutral button (btn-neutral: the theme's text on its control-border fill) falls
  // to 4.69:1 when hovered, under AAA's 7:1 (color-contrast-enhanced): the form's Back and Cancel
  // here, and every Back, Cancel and Close like them. Its hover also moves on a 0.15 s
  // transition that ignores prefers-reduced-motion (base.css). KitButton draws its hover from the
  // kit's tokens, which hold their hover pairs to 7:1, and honors reduced motion.
  test.fixme('keeps AAA contrast on a hovered button', async ({ admin }) => {
    await admin.goto('/admin/teahouse/raffles')
    await admin.getByRole('button', { name: 'New Raffle' }).click()
    for (const name of ['Back', 'Cancel']) {
      await admin.getByRole('button', { name, exact: true }).hover()
      await admin.waitForFunction(() =>
        document
          .getAnimations()
          .every((a) => !(a instanceof CSSTransition) || a.playState !== 'running'),
      )
      expect(await axeViolations(admin, { tags: [...WCAG_22_AA, 'wcag2aaa'] })).toEqual([])
    }
  })
})

// -- An announcement's times: on its own clock, not the admin's ------------------------------

const ANNOUNCEMENT = 'Lantern Night'
const DESTINATION = 'Lantern Night channel'

interface AnnouncementList {
  announcements: {
    id: number
    title: string
    timezone: string
    startLocal: string
    endLocal: string
    onceLocal: string
    startAt: string | null
    endAt: string | null
    nextPostAt: string | null
  }[]
}

interface AnnouncementTypeList {
  types: { id: number; name: string }[]
}

test.describe('the announcement form', () => {
  // Unlike a raffle's, an announcement's times are the wall-clock times of the zone it names,
  // sent as typed with that zone, and the server works out the instants. An admin in Chicago
  // sets a Tokyo evening, so a field that turned the time into the admin's own zone shows.
  test.use({ timezoneId: 'America/Chicago' })

  test.beforeEach(async ({ staff }) => {
    // No webhook, so nothing the test schedules is ever posted, even held back.
    const answer = await staff.post('/api/v1/announcement-types', {
      data: { name: DESTINATION, webhookUrl: '' },
    })
    expect(answer.ok(), await answer.text()).toBe(true)
  })

  test.afterEach(async ({ staff }) => {
    const { announcements } = await json<AnnouncementList>(staff.get('/api/v1/announcements'))
    for (const a of announcements.filter((a) => a.title === ANNOUNCEMENT)) {
      expect((await staff.delete(`/api/v1/announcements/${String(a.id)}`)).ok()).toBe(true)
    }
    const { types } = await json<AnnouncementTypeList>(staff.get('/api/v1/announcement-types'))
    for (const type of types.filter((t) => t.name === DESTINATION)) {
      expect((await staff.delete(`/api/v1/announcement-types/${String(type.id)}`)).ok()).toBe(true)
    }
  })

  test('keeps its times on the clock of its own zone, and passes axe at AAA', async ({
    admin,
    staff,
  }) => {
    await admin.goto('/admin/teahouse/announcements')
    await admin.getByRole('button', { name: 'New Announcement' }).click()
    await expect(admin.getByRole('heading', { name: title('New Announcement') })).toBeVisible()

    await admin.getByRole('textbox', { name: 'Announcement title' }).fill(ANNOUNCEMENT)
    await admin.getByRole('combobox', { name: 'Announcement type' }).selectOption(DESTINATION)
    await admin.getByRole('combobox', { name: 'Timezone' }).selectOption('Asia/Tokyo')
    await admin.getByLabel('Start date and time').fill('2027-03-20T19:00')
    await admin.getByLabel('End date and time').fill('2027-03-20T22:30')
    await admin
      .getByRole('textbox', { name: /^The announcement body/ })
      .fill('Lanterns go up at dusk.')
    await admin.getByRole('combobox', { name: 'Schedule kind' }).selectOption('once')
    await admin.getByLabel('One-time post date and time').fill('2027-03-20T18:00')
    expect(await axeAAA(admin)).toEqual([])
    await admin.getByRole('button', { name: 'Create Announcement' }).click()
    await expect(admin.getByText('Announcement created')).toBeVisible()

    // The times arrive as typed, with the zone; Tokyo is nine hours ahead of UTC all year.
    // Read as Chicago's (five hours behind in March), the start would be 00:00 the next day.
    const { announcements } = await json<AnnouncementList>(staff.get('/api/v1/announcements'))
    const saved = announcements.find((a) => a.title === ANNOUNCEMENT)
    expect(saved).toMatchObject({
      timezone: 'Asia/Tokyo',
      startLocal: '2027-03-20T19:00',
      endLocal: '2027-03-20T22:30',
      onceLocal: '2027-03-20T18:00',
      startAt: '2027-03-20T10:00:00Z',
      endAt: '2027-03-20T13:30:00Z',
      nextPostAt: '2027-03-20T09:00:00Z',
    })

    // Opened again, the form shows the times as they were typed, in Tokyo's zone.
    await admin.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(admin.getByRole('heading', { name: title('Edit Announcement') })).toBeVisible()
    await expect(admin.getByRole('combobox', { name: 'Timezone' })).toHaveValue('Asia/Tokyo')
    await expect(admin.getByLabel('Start date and time')).toHaveValue('2027-03-20T19:00')
    await expect(admin.getByLabel('End date and time')).toHaveValue('2027-03-20T22:30')
    await expect(admin.getByLabel('One-time post date and time')).toHaveValue('2027-03-20T18:00')
  })
})

// -- The theme editor ----------------------------------------------------------------------

const THEME = 'Paper Lantern'

interface StyleList {
  styles: { id: number; name: string }[]
}

async function deleteThemes(staff: APIRequestContext): Promise<void> {
  const { styles } = await json<StyleList>(staff.get('/api/v1/styles'))
  for (const style of styles.filter((s) => s.name === THEME)) {
    expect((await staff.delete(`/api/v1/styles/${String(style.id)}`)).ok()).toBe(true)
  }
}

test.describe('the theme editor', () => {
  test.afterEach(async ({ staff }) => {
    await deleteThemes(staff)
  })

  test('edits a new theme’s name and colors, and passes axe at AAA', async ({ admin }) => {
    await admin.goto('/admin/system/themes')
    await expect(admin.getByRole('heading', { name: title('Themes') })).toBeVisible()
    await admin.getByRole('button', { name: /New Theme$/ }).click()
    await admin.getByRole('textbox', { name: 'Theme name' }).fill(THEME)

    // Each color is a picker and a text field, kept together.
    const accent = admin.getByRole('textbox', { name: 'Primary accent', exact: true })
    await accent.fill('#c9a27e')
    await accent.press('Tab')
    await expect(admin.getByLabel('Primary accent color', { exact: true })).toHaveValue('#c9a27e')
    expect(await axeAAA(admin)).toEqual([])
  })

  // The save's own `resource_changed` themes event reloads the list while the save waits for
  // its answer, which once closed the editor and failed the save's last step.
  test('saves a new theme and keeps it open', async ({ admin, staff }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: /New Theme$/ }).click()
    await admin.getByRole('textbox', { name: 'Theme name' }).fill(THEME)
    const accent = admin.getByRole('textbox', { name: 'Primary accent', exact: true })
    await accent.fill('#c9a27e')
    await accent.press('Tab')
    await admin.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(admin.getByText('Theme created')).toBeVisible()
    await expect(admin.getByRole('textbox', { name: 'Theme name' })).toHaveValue(THEME)

    const { styles } = await json<StyleList>(staff.get('/api/v1/styles'))
    const id = styles.find((s) => s.name === THEME)?.id
    const { tokens } = await json<{ tokens: Record<string, string> }>(
      staff.get(`/api/v1/styles/${String(id)}`),
    )
    expect(tokens).toMatchObject({ accent: '#c9a27e' })
  })

  // The preview is Senpan's own, as no kit component replaces it; its headings once skipped
  // from the page's h3 to h5.
  test('shows its live preview and WCAG check, and passes axe at AAA', async ({ admin }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: /New Theme$/ }).click()
    await admin.getByRole('button', { name: /^Live preview/ }).click()
    await admin.getByRole('button', { name: /^Check WCAG compliance/ }).click()
    expect(await axeAAA(admin)).toEqual([])
  })
})

// -- A confirm and a dialog ----------------------------------------------------------------

test.describe('a confirm', () => {
  test.beforeEach(async ({ staff }) => {
    await deleteThemes(staff)
    const answer = await staff.post('/api/v1/styles', {
      data: { name: THEME, tokens: {}, isPublic: false, boardFlourish: '', numberFlourish: '' },
    })
    expect(answer.ok()).toBe(true)
  })

  test.afterEach(async ({ staff }) => {
    await deleteThemes(staff)
  })

  /** The confirm: a dialog today, an alert dialog in the kit. */
  function confirmDialog(page: Page) {
    return page.getByRole('alertdialog').or(page.getByRole('dialog'))
  }

  test('asks before a theme is deleted, keeps it on Escape, and passes axe at AAA', async ({
    admin,
    staff,
  }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: THEME }).click()
    const remove = admin.getByRole('button', { name: 'Delete', exact: true })
    await remove.click()

    const confirm = confirmDialog(admin)
    await expect(confirm.getByRole('heading', { name: 'Delete theme' })).toBeVisible()
    await expect(confirm.getByText('Delete this theme?')).toBeVisible()
    // The safe answer has the focus first.
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused()
    expect(await axeAAA(admin)).toEqual([])

    // Escape answers no: the theme stays, and the focus goes back to what opened it.
    await admin.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    await expect(remove).toBeFocused()
    await expect(admin.getByRole('button', { name: THEME })).toBeVisible()

    await remove.click()
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(admin.getByText('Theme deleted')).toBeVisible()
    const { styles } = await json<StyleList>(staff.get('/api/v1/styles'))
    expect(styles.filter((s) => s.name === THEME)).toEqual([])
  })

  // Finding: ConfirmModal's dialog is named "Dialog", ModalOverlay's fallback, not by its
  // title, and is a dialog where a confirm is an alert dialog. KitConfirmHost's confirm() names
  // its alert dialog by the title.
  test.fixme('is an alert dialog named by its title', async ({ admin }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: THEME }).click()
    await admin.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(admin.getByRole('alertdialog', { name: 'Delete theme' })).toBeVisible()
  })
})

test('the password dialog holds the focus, closes on Escape, and passes axe at AAA', async ({
  admin,
}) => {
  await admin.goto('/admin/bingo/cards')
  await admin.getByRole('button', { name: 'User Options' }).click()
  const opener = admin.getByRole('button', { name: 'Change Password' })
  await opener.click()

  const dialog = admin.getByRole('dialog', { name: 'Change password' })
  await expect(dialog).toBeVisible()
  const current = dialog.getByLabel('Current password')
  await expect(current).toBeFocused()
  expect(await axeAAA(admin)).toEqual([])

  // Tab runs through the dialog and around again; it never leaves it.
  const submit = dialog.getByRole('button', { name: 'Change Password' })
  for (let i = 0; i < 4; i++) {
    await admin.keyboard.press('Tab')
  }
  await expect(submit).toBeFocused()
  await admin.keyboard.press('Tab')
  await expect(current).toBeFocused()
  await admin.keyboard.press('Shift+Tab')
  await expect(submit).toBeFocused()

  await admin.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

// -- A list put in order: the patterns of a category ---------------------------------------

const CATEGORY = 'Keyboard Order'
const FIRST = 'Top Corners'
const SECOND = 'Bottom Corners'

interface PatternList {
  patterns: { id: number; name: string; categoryId: number; sortOrder: number }[]
  categories: { id: number; name: string }[]
}

/** The category's pattern names, in the order the server keeps them. */
async function savedOrder(staff: APIRequestContext): Promise<string[]> {
  const { patterns, categories } = await json<PatternList>(staff.get('/api/v1/patterns'))
  const category = categories.find((c) => c.name === CATEGORY)
  return patterns
    .filter((p) => p.categoryId === category?.id)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((p) => p.name)
}

test.describe('the patterns of a category', () => {
  async function clear(staff: APIRequestContext): Promise<void> {
    const { patterns, categories } = await json<PatternList>(staff.get('/api/v1/patterns'))
    for (const pattern of patterns.filter((p) => p.name === FIRST || p.name === SECOND)) {
      expect((await staff.delete(`/api/v1/patterns/${String(pattern.id)}`)).ok()).toBe(true)
    }
    for (const category of categories.filter((c) => c.name === CATEGORY)) {
      const path = `/api/v1/pattern-categories/${String(category.id)}`
      expect((await staff.delete(path)).ok()).toBe(true)
    }
  }

  test.beforeEach(async ({ staff }) => {
    await clear(staff)
    const category = await json<{ id: number }>(
      staff.post('/api/v1/pattern-categories', { data: { name: CATEGORY } }),
    )
    // The server refuses two patterns with one grid, so these two are unlike any other.
    for (const [name, cells] of [
      [
        FIRST,
        [
          [0, 0],
          [0, 4],
          [1, 2],
        ],
      ],
      [
        SECOND,
        [
          [4, 0],
          [4, 4],
          [3, 2],
        ],
      ],
    ] as const) {
      const answer = await staff.post('/api/v1/patterns', {
        data: { name, categoryId: category.id, patternData: grid(cells.map(([r, c]) => [r, c])) },
      })
      expect(answer.ok(), await answer.text()).toBe(true)
    }
  })

  test.afterEach(async ({ staff }) => {
    await clear(staff)
  })

  test('are listed in their saved order, and pass axe at AAA', async ({ admin, staff }) => {
    await admin.goto('/admin/bingo/patterns')
    await expect(admin.getByRole('heading', { name: title('Patterns') })).toBeVisible()
    await expect(admin.getByRole('button', { name: `Rename pattern ${FIRST}` })).toBeVisible()
    const names = admin.getByRole('button', { name: /^Rename pattern / })
    const shown = (await names.allTextContents()).map((n) => n.trim())
    expect(shown.filter((n) => n === FIRST || n === SECOND)).toEqual([FIRST, SECOND])
    expect(await savedOrder(staff)).toEqual([FIRST, SECOND])
    expect(await axeAAA(admin)).toEqual([])
  })

  // Finding: the patterns are put in order only by dragging (vue-draggable-plus). Their drag
  // handles have no role, no name and no tab stop, and no key or button moves a pattern
  // (WCAG 2.1.1 and 2.5.7). KitReorderList moves each row by its Up and Down buttons and by the
  // arrow keys on its handle.
  test.fixme('are put in order by keyboard', async ({ admin, staff }) => {
    await admin.goto('/admin/bingo/patterns')
    const down = admin.getByRole('button', { name: `Move ${FIRST} down` })
    await down.focus()
    await admin.keyboard.press('Enter')
    await expect.poll(() => savedOrder(staff)).toEqual([SECOND, FIRST])
    // The moved row keeps the focus, so a second press goes on from the first.
    const handle = admin.getByRole('button', { name: new RegExp(`^Move ${FIRST}:`) })
    await handle.focus()
    await admin.keyboard.press('ArrowUp')
    await expect.poll(() => savedOrder(staff)).toEqual([FIRST, SECOND])
    expect(await axeAAA(admin)).toEqual([])
  })
})
