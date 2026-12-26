import type { APIRequestContext, Page } from '@playwright/test'
import { axeViolations, WCAG_22_AA } from '@jwill89/test-a11y'
import { axeAAA, expect, pick, test, title, toast } from './fixtures.ts'

/**
 * The admin screens the move onto the component kit changes most, signed in as the run's
 * temporary admin (fixtures.ts): a manager list with its search, sort and pages, a form with a
 * date and a time, the theme editor, a confirm and a dialog, and a list put in order. Each finds
 * everything by role and name, never by a class, so it holds as each piece moves onto the kit,
 * and each screen is held to axe at WCAG 2.2 AA and AAA.
 */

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
    await admin.getByRole('searchbox', { name: 'Search by ID or player' }).fill(GUEST)
    await pick(admin.getByRole('combobox', { name: 'Rows on a page' }), '10')
    await expect(guests).toHaveCount(10)

    // A first click sorts a column ascending, a second descending.
    const player = admin.getByRole('columnheader', { name: /^Player/ }).getByRole('button')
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
    await admin.getByRole('searchbox', { name: 'Search by ID or player' }).fill(`${GUEST} 07`)
    await expect(guests).toHaveCount(1)
    await expect(admin.getByRole('button', { name: /^Next/ })).toHaveCount(0)
    expect(await axeAAA(admin)).toEqual([])
  })

  test('sort from the keyboard, and their headings say how they sort', async ({ admin }) => {
    await admin.goto('/admin/bingo/cards')
    await admin.getByRole('searchbox', { name: 'Search by ID or player' }).fill(GUEST)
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

// -- A list of current and closed items, and its form: raffles ---------------------------------

const RAFFLE = 'Moonlit Tea Raffle'

/** Types a moment into a date and time field, part by part, as a person does. */
async function typeMoment(
  page: Page,
  label: string,
  parts: { month: string; day: string; year: string; hour: string; minute: string; half: string },
): Promise<void> {
  const field = page.getByRole('group', { name: label, exact: true })
  for (const [name, typed] of [
    [/^month/, parts.month],
    [/^day/, parts.day],
    [/^year/, parts.year],
    [/^hour/, parts.hour],
    [/^minute/, parts.minute],
    [/^AM\/PM/, parts.half],
  ] as const) {
    await field.getByRole('spinbutton', { name }).click()
    await page.keyboard.type(typed)
  }
}

/** What a date and time field shows, its parts and the marks between them. */
async function shownMoment(page: Page, label: string): Promise<string> {
  const text = await page.getByRole('group', { name: label, exact: true }).first().innerText()
  return text.replace(/\s+/g, '')
}

interface RaffleList {
  raffles: { id: number; title: string; availableFrom: string; availableTo: string }[]
}

test.describe('raffles', () => {
  // The admin types times on their own clock; the server keeps them in UTC. A zone that is not
  // UTC shows the conversion happen, both ways.
  test.use({ timezoneId: 'America/Chicago', locale: 'en-US' })

  test.afterEach(async ({ staff }) => {
    const { raffles } = await json<RaffleList>(staff.get('/api/v1/raffles'))
    for (const raffle of raffles.filter((r) => r.title === RAFFLE)) {
      expect((await staff.delete(`/api/v1/raffles/${String(raffle.id)}`)).ok()).toBe(true)
    }
  })

  test('save a date and time on the admin’s clock, show it again, and pass axe at AAA', async ({
    admin,
    staff,
  }) => {
    await admin.goto('/admin/teahouse/raffles')
    await admin.getByRole('button', { name: 'New Raffle' }).click()
    await expect(admin.getByRole('heading', { name: title('New Raffle') })).toBeVisible()

    await admin.getByRole('textbox', { name: 'Title' }).fill(RAFFLE)
    await typeMoment(admin, 'Opens', {
      month: '01',
      day: '15',
      year: '2027',
      hour: '07',
      minute: '30',
      half: 'PM',
    })
    await typeMoment(admin, 'Closes', {
      month: '01',
      day: '16',
      year: '2027',
      hour: '09',
      minute: '00',
      half: 'PM',
    })
    // Enter in the editor's link bar adds the link, and leaves the raffle unsaved.
    await admin.getByRole('button', { name: 'Link', exact: true }).first().click()
    await admin.getByRole('textbox', { name: 'Link address' }).fill('https://example.com')
    await admin.keyboard.press('Enter')
    await expect(admin.getByRole('textbox', { name: 'Link address' })).toBeHidden()
    await expect(admin.getByRole('heading', { name: title('New Raffle') })).toBeVisible()
    expect(await axeAAA(admin)).toEqual([])
    await admin.getByRole('button', { name: 'Save Raffle' }).click()
    await expect(toast(admin, 'Raffle created')).toBeVisible()

    // 19:30 in Chicago in January is 01:30 the next day in UTC.
    const { raffles } = await json<RaffleList>(staff.get('/api/v1/raffles'))
    const saved = raffles.find((r) => r.title === RAFFLE)
    expect(saved?.availableFrom).toBe('2027-01-16T01:30:00Z')
    expect(saved?.availableTo).toBe('2027-01-17T03:00:00Z')

    // Opened again, the form shows the times as they were typed.
    await admin.getByRole('button', { name: `Edit ${RAFFLE}`, exact: true }).click()
    expect(await shownMoment(admin, 'Opens')).toContain('01/15/2027,07:30PM')
    expect(await shownMoment(admin, 'Closes')).toContain('01/16/2027,09:00PM')
  })

  test('are closed and reopened from their rows, the list and the item’s page passing axe at AAA', async ({
    admin,
    raffle,
  }) => {
    await admin.goto('/admin/teahouse/raffles')
    const current = admin.getByRole('table', { name: 'Current raffles' })
    const closed = admin.getByRole('table', { name: 'Closed raffles' })
    await expect(current.getByRole('button', { name: raffle.title, exact: true })).toBeVisible()
    expect(await axeAAA(admin)).toEqual([])

    await current.getByRole('button', { name: `Close ${raffle.title}` }).click()
    await admin.getByRole('alertdialog').getByRole('button', { name: 'Close', exact: true }).click()
    await expect(closed.getByRole('button', { name: raffle.title, exact: true })).toBeVisible()
    await closed.getByRole('button', { name: `Reopen ${raffle.title}` }).click()
    await expect(current.getByRole('button', { name: raffle.title, exact: true })).toBeVisible()

    await current.getByRole('button', { name: raffle.title, exact: true }).click()
    await expect(admin.getByRole('heading', { name: 'Add Entry' })).toBeVisible()
    expect(await axeAAA(admin)).toEqual([])
  })

  for (const width of [1280, 390]) {
    test(`keep Save on screen, and nothing past the edge, at ${String(width)} px`, async ({
      admin,
      raffle,
    }) => {
      await admin.setViewportSize({ width, height: 800 })
      await admin.goto('/admin/teahouse/raffles')
      const table = admin.getByRole('table', { name: 'Current raffles' })
      // An action is an icon in the wide table, and has its word back on the card.
      const word = table.getByRole('button', { name: `Edit ${raffle.title}` }).getByText('Edit')
      expect(((await word.boundingBox())?.width ?? 0) > 10).toBe(width < 768)
      await table.getByRole('button', { name: `Edit ${raffle.title}` }).click()

      const save = admin.getByRole('button', { name: 'Save Raffle' })
      await expect(save).toBeInViewport({ ratio: 1 })
      await admin.getByRole('heading', { name: 'Signing Up' }).scrollIntoViewIfNeeded()
      await expect(save).toBeInViewport({ ratio: 1 })
      expect(
        await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true)
    })
  }

  test('keep AAA contrast on a hovered button', async ({ admin }) => {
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
  test.use({ timezoneId: 'America/Chicago', locale: 'en-US' })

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

    await admin.getByRole('textbox', { name: 'Title' }).fill(ANNOUNCEMENT)
    await admin.getByRole('combobox', { name: 'Type' }).click()
    await admin.getByRole('option', { name: DESTINATION }).click()
    await admin.getByRole('combobox', { name: 'Time Zone' }).fill('tokyo')
    await admin.getByRole('option', { name: 'Asia/Tokyo' }).click()
    const evening = { month: '03', day: '20', year: '2027', half: 'PM' }
    await typeMoment(admin, 'Starts', { ...evening, hour: '07', minute: '00' })
    await typeMoment(admin, 'Ends', { ...evening, hour: '10', minute: '30' })
    await admin
      .getByRole('textbox', { name: 'Description (required)' })
      .fill('Lanterns go up at dusk.')
    await admin.getByRole('button', { name: 'Once' }).click()
    await typeMoment(admin, 'Posts At (required)', { ...evening, hour: '06', minute: '00' })
    expect(await axeAAA(admin)).toEqual([])
    await admin.getByRole('button', { name: 'Save Announcement' }).click()
    await expect(toast(admin, 'Announcement created')).toBeVisible()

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
    await admin.getByRole('button', { name: `Edit ${ANNOUNCEMENT}` }).click()
    await expect(admin.getByRole('heading', { name: title('Edit Announcement') })).toBeVisible()
    await expect(admin.getByRole('combobox', { name: 'Time Zone' })).toHaveValue('Asia/Tokyo')
    expect(await shownMoment(admin, 'Starts')).toContain('03/20/2027,07:00PMGMT+9')
    expect(await shownMoment(admin, 'Ends')).toContain('03/20/2027,10:30PMGMT+9')
    expect(await shownMoment(admin, 'Posts At (required)')).toContain('03/20/2027,06:00PMGMT+9')
  })
})

// -- The forms of the lists put in order by hand ------------------------------------------------

test.describe('the forms of the lists put in order by hand', () => {
  for (const [name, path, open] of [
    ['a tea room', 'teahouse/tea-rooms', 'New Tea Room'],
    ['an affiliate', 'teahouse/affiliates', 'New Affiliate'],
    ['a game preset', 'bingo/presets', 'New Preset'],
  ] as const) {
    test(`${name}’s says what is missing, and passes axe at AAA, wide and on a phone`, async ({
      admin,
    }) => {
      for (const width of [1280, 390]) {
        await admin.setViewportSize({ width, height: 800 })
        await admin.goto(`/admin/${path}`)
        await admin.getByRole('button', { name: open }).click()
        await expect(admin.getByRole('heading', { name: title(open) })).toBeVisible()
        const save = admin.getByRole('button', { name: /^Save / })
        await expect(save).toBeInViewport({ ratio: 1 })
        await save.click()
        await expect(admin.getByText('Something is missing: see the marked fields.')).toBeVisible()
        expect(await axeAAA(admin)).toEqual([])
        expect(
          await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true)
      }
    })
  }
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

/** Sets a color by its hex, in the picker its button opens. */
async function setColor(page: Page, name: string, hex: string): Promise<void> {
  const color = page.getByRole('button', { name, exact: true })
  await color.click()
  await page.getByRole('textbox', { name: 'Hex' }).fill(hex)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(color).toContainText(new RegExp(hex, 'i'))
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

    await setColor(admin, 'Primary accent', '#c9a27e')
    expect(await axeAAA(admin)).toEqual([])
  })

  // The save's own `resource_changed` themes event reloads the list while the save waits for
  // its answer, which once closed the editor and failed the save's last step.
  test('saves a new theme and keeps it open', async ({ admin, staff }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: /New Theme$/ }).click()
    await admin.getByRole('textbox', { name: 'Theme name' }).fill(THEME)
    await setColor(admin, 'Primary accent', '#c9a27e')
    await admin.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(toast(admin, 'Theme created')).toBeVisible()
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

  test('asks before a theme is deleted, keeps it on Escape, and passes axe at AAA', async ({
    admin,
    staff,
  }) => {
    await admin.goto('/admin/system/themes')
    await admin.getByRole('button', { name: THEME }).click()
    const remove = admin.getByRole('button', { name: 'Delete', exact: true })
    await remove.click()

    const confirm = admin.getByRole('alertdialog', { name: 'Delete theme' })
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
    await expect(toast(admin, 'Theme deleted')).toBeVisible()
    const { styles } = await json<StyleList>(staff.get('/api/v1/styles'))
    expect(styles.filter((s) => s.name === THEME)).toEqual([])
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
  const close = dialog.getByRole('button', { name: 'Close' })
  await expect(close).toBeFocused()
  await admin.keyboard.press('Tab')
  await expect(current).toBeFocused()
  await admin.keyboard.press('Shift+Tab')
  await expect(close).toBeFocused()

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
    const row = (name: string) =>
      admin.getByRole('listitem').filter({
        has: admin.getByRole('button', { name: `Edit ${name}`, exact: true }),
      })
    await expect(row(FIRST)).toBeVisible()
    // The one right after the other, in one list.
    await expect(row(FIRST).locator('xpath=following-sibling::*[1]')).toContainText(SECOND)
    expect(await savedOrder(staff)).toEqual([FIRST, SECOND])
    expect(await axeAAA(admin)).toEqual([])
  })

  test('are put in order by keyboard', async ({ admin, staff }) => {
    await admin.goto('/admin/bingo/patterns')
    await admin.getByRole('switch', { name: 'Arrow buttons' }).click()
    const later = admin.getByRole('button', { name: `Move ${FIRST} later` })
    await later.focus()
    await admin.keyboard.press('Enter')
    await expect.poll(() => savedOrder(staff)).toEqual([SECOND, FIRST])
    // The moved row keeps the focus, so a second press goes on from the first.
    const handle = admin.getByRole('button', { name: new RegExp(`^Move ${FIRST}:`) })
    await handle.focus()
    await admin.keyboard.press('ArrowLeft')
    await expect.poll(() => savedOrder(staff)).toEqual([FIRST, SECOND])
    expect(await axeAAA(admin)).toEqual([])
  })
})

// -- A list put in order, its rows full of buttons: the tea rooms ---------------------------

const ROOMS = ['Order Room One', 'Order Room Two']

interface TeaRoomList {
  teaRooms: { id: number; name: string }[]
}

test.describe('the tea rooms', () => {
  /** The run's own rooms, in the order the server keeps them. */
  async function rooms(staff: APIRequestContext): Promise<TeaRoomList['teaRooms']> {
    const { teaRooms } = await json<TeaRoomList>(staff.get('/api/v1/tea-rooms'))
    return teaRooms.filter((room) => ROOMS.includes(room.name))
  }
  async function clear(staff: APIRequestContext): Promise<void> {
    for (const room of await rooms(staff)) {
      expect((await staff.delete(`/api/v1/tea-rooms/${String(room.id)}`)).ok()).toBe(true)
    }
  }

  test.beforeEach(async ({ staff }) => {
    await clear(staff)
    for (const [index, name] of ROOMS.entries()) {
      const answer = await staff.post('/api/v1/tea-rooms', {
        data: {
          name,
          subtitle: 'By the garden',
          roomOwner: '',
          roomNumber: String(index + 1),
          costPerHalfHour: 150000,
          hashtags: '#popular #ambient',
          description: '',
          seasonal: false,
          open: true,
          lockable: true,
          discounted: false,
          locked: false,
          lockedUntil: null,
          image: '',
          color: '#e53170',
        },
      })
      expect(answer.ok(), await answer.text()).toBe(true)
    }
  })

  test.afterEach(async ({ staff }) => {
    await clear(staff)
  })

  test('are put in order by their arrows once switched on, their buttons beside their words', async ({
    admin,
    staff,
  }) => {
    await admin.setViewportSize({ width: 1440, height: 900 })
    await admin.goto('/admin/teahouse/tea-rooms')
    const [first, second] = (await rooms(staff)).map((room) => room.name)
    const row = admin.getByRole('listitem').filter({
      has: admin.getByRole('heading', { name: new RegExp(`^${first ?? ''}`) }),
    })
    // On one line, its foot above the foot of the words: they add nothing to the row's height.
    const foot = async (part: ReturnType<Page['getByRole']>) => {
      const box = await part.boundingBox()
      return (box?.y ?? 0) + (box?.height ?? 0)
    }
    const words = await foot(row.getByText('#popular #ambient'))
    for (const name of [/^Post/, /^Lock/, `Delete ${first ?? ''}`]) {
      expect(await foot(row.getByRole('button', { name }))).toBeLessThan(words)
    }

    const down = admin.getByRole('button', { name: `Move ${first ?? ''} down`, exact: true })
    await expect(down).toHaveCount(0)
    await admin.getByRole('switch', { name: 'Arrow buttons' }).click()
    await down.click()
    await expect
      .poll(async () => (await rooms(staff)).map((room) => room.name))
      .toEqual([second, first])
    expect(await axeAAA(admin)).toEqual([])

    // The choice is kept, and is every list's.
    await admin.goto('/admin/teahouse/affiliates')
    await admin.goto('/admin/teahouse/tea-rooms')
    await expect(down).toBeVisible()
  })
})

// -- A part that folds ----------------------------------------------------------------------

test('a part that folds lights its whole row when pointed at', async ({ admin }) => {
  await admin.goto('/admin/atelier/fonts')
  const button = admin.getByRole('button', { name: 'Embed on External Sites' })
  await button.hover()
  const sizes = await button.evaluate((lit) => {
    const panel = lit.closest('h3')?.parentElement
    return [lit.getBoundingClientRect(), panel?.getBoundingClientRect()].map(
      (box) => box && { left: box.left, top: box.top, width: box.width, height: box.height },
    )
  })
  expect(sizes[0]).toEqual(sizes[1])
  expect(await axeAAA(admin)).toEqual([])
})
