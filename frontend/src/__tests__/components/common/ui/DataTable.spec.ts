import { describe, it, expect } from 'vitest'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import DataTable, {
  type DataColumn,
  type DataTableView,
} from '@/components/common/ui/DataTable.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, allByText, byRole, byText, closestRole, hasRole } from '@/__tests__/queries'

/** A cell: a cell in a table, a gridcell in a grid. */
const CELL = ['cell', 'gridcell']

/** The column headers, in order. */
function headers(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return allByRole(wrapper, 'columnheader')
}

/** The rows that hold data: rows with cells, so not the header row. */
function dataRows(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return allByRole(wrapper, 'row').filter((row) => hasRole(row, CELL))
}

/** A row's cells, in order. */
function cells(row: DOMWrapper<Element>): DOMWrapper<Element>[] {
  return allByRole(row, CELL)
}

/** The first cell of every data row, as read down the table. */
function names(wrapper: VueWrapper): string[] {
  return dataRows(wrapper).map((row) => cells(row)[0]!.text())
}

/**
 * Sorts by a column as a person does: with the button in its header where there is one,
 * as the kit draws it, or the header itself, which takes the click here.
 */
async function sortBy(header: DOMWrapper<Element>): Promise<void> {
  const [button] = allByRole(header, 'button')
  await (button ?? header).trigger('click')
}

/**
 * The controls that open and close a row's details, as assistive technology finds them: a
 * button that says whether it is expanded. Each is the row itself here, and a button in the
 * row in the kit.
 */
function expanders(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return allByRole(wrapper, 'button').filter((b) => b.attributes('aria-expanded') !== undefined)
}

/** The detail slot's text, once per open detail row. */
const DETAIL = 'Row details'

/**
 * The sort chevron a sorted header draws. Found by its class: the header carries no
 * `aria-sort`, so nothing tells assistive technology which column the table is sorted by.
 */
const SORT_ICON = '.data-table__sort-icon'

interface Row {
  id: number
  name: string
  count: number
}

const columns: DataColumn[] = [
  { key: 'name', label: 'Name', sortable: true },
  { key: 'count', label: 'Count', align: 'center' },
]

const rows: Row[] = [
  { id: 1, name: 'Alpha', count: 3 },
  { id: 2, name: 'Beta', count: 7 },
]

describe('DataTable', () => {
  it('renders a header per column and a row per item', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, rowKey: 'id' } })
    expect(headers(wrapper).map((h) => h.text())).toEqual(['Name', 'Count'])
    expect(dataRows(wrapper)).toHaveLength(2)
  })

  it('renders default cell values from the row keys', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, rowKey: 'id' } })
    const firstRow = cells(dataRows(wrapper)[0]!)
    expect(firstRow[0]!.text()).toBe('Alpha')
    expect(firstRow[1]!.text()).toBe('3')
  })

  it('marks sortable headers and sorts the rows itself on click', async () => {
    const wrapper = mount(DataTable, { props: { columns, rows, rowKey: 'id' } })
    const [name, count] = headers(wrapper)
    // Only a class marks a header sortable: it is no button and has no `aria-sort`.
    expect(name!.classes()).toContain('is-sortable')
    expect(count!.classes()).not.toContain('is-sortable')
    await sortBy(name!)
    expect(names(wrapper)).toEqual(['Alpha', 'Beta'])
    await sortBy(name!)
    expect(names(wrapper)).toEqual(['Beta', 'Alpha'])
  })

  it('does not sort on a non-sortable column', async () => {
    const wrapper = mount(DataTable, { props: { columns, rows, rowKey: 'id' } })
    await sortBy(byRole(wrapper, 'columnheader', { name: 'Count' }))
    expect(wrapper.find(SORT_ICON).exists()).toBe(false)
    expect(names(wrapper)).toEqual(['Alpha', 'Beta'])
  })

  it('opens on the column given by defaultSort, in the given direction', () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id', defaultSort: { key: 'name', dir: 'desc' as const } },
    })
    expect(names(wrapper)).toEqual(['Beta', 'Alpha'])
    const [name, count] = headers(wrapper)
    expect(name!.find(SORT_ICON).exists()).toBe(true)
    expect(count!.find(SORT_ICON).exists()).toBe(false)
  })

  it('points the sort icon in the sorted direction', () => {
    const asc = mount(DataTable, {
      props: { columns, rows, rowKey: 'id', defaultSort: { key: 'name', dir: 'asc' as const } },
    })
    const desc = mount(DataTable, {
      props: { columns, rows, rowKey: 'id', defaultSort: { key: 'name', dir: 'desc' as const } },
    })
    // The global stub exposes the rendered icon name as `data-icon`.
    expect(asc.find(SORT_ICON).attributes('data-icon')).toBe('chevron-up')
    expect(desc.find(SORT_ICON).attributes('data-icon')).toBe('chevron-down')
  })

  it('sorts numerically, not lexically, on a numeric column', async () => {
    const many = [
      { id: 1, name: 'a', count: 10 },
      { id: 2, name: 'b', count: 9 },
      { id: 3, name: 'c', count: 100 },
    ]
    const cols: DataColumn[] = [{ key: 'count', label: 'Count', sortable: true }]
    const wrapper = mount(DataTable, { props: { columns: cols, rows: many, rowKey: 'id' } })
    await sortBy(byRole(wrapper, 'columnheader', { name: 'Count' }))
    expect(dataRows(wrapper).map((row) => row.text())).toEqual(['9', '10', '100'])
  })

  it('filters rows, and reports the filtered total rather than the page size', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id', filter: 'alp' },
    })
    expect(names(wrapper)).toEqual(['Alpha'])
    const view = wrapper.emitted('update:view')?.at(-1)?.[0] as { total: number }
    expect(view.total).toBe(1)
  })

  it('honors a custom filterFn over the default all-column match', () => {
    const wrapper = mount(DataTable, {
      props: {
        columns,
        rows,
        rowKey: 'id',
        filter: '7',
        // Only match on name, so the row whose *count* is 7 must not appear.
        filterFn: (r: unknown, q: string) => (r as Row).name.toLowerCase().includes(q),
      },
    })
    expect(names(wrapper)).toEqual([])
  })

  it('sorts BEFORE paginating, so page 1 holds the true first rows', async () => {
    // The bug this guards: sorting a page instead of the list. Descending by
    // name, page 1 of 1-per-page must be Gamma - not Alpha reordered in place.
    const three = [
      { id: 1, name: 'Alpha', count: 1 },
      { id: 2, name: 'Beta', count: 2 },
      { id: 3, name: 'Gamma', count: 3 },
    ]
    const wrapper = mount(DataTable, {
      props: {
        columns,
        rows: three,
        rowKey: 'id',
        pageSize: 1,
        defaultSort: { key: 'name', dir: 'desc' as const },
      },
    })
    expect(names(wrapper)).toEqual(['Gamma'])
    const view = wrapper.emitted('update:view')?.at(-1)?.[0] as { totalPages: number }
    expect(view.totalPages).toBe(3)
  })

  it('clamps the page back into range when the filter shrinks the result set', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id', pageSize: 1, page: 2 },
    })
    expect(names(wrapper)).toEqual(['Beta'])
    await wrapper.setProps({ filter: 'alp' })
    expect(wrapper.emitted('update:page')?.at(-1)).toEqual([1])
  })

  it('applies alignment classes from the column align option', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, rowKey: 'id' } })
    // The table's own class API: alignment is for the eye, with no ARIA to read.
    expect(byRole(wrapper, 'columnheader', { name: 'Count' }).classes()).toContain('ta-center')
  })

  it('applies a per-row class from the rowClass function', () => {
    const wrapper = mount(DataTable, {
      props: {
        columns,
        rows,
        rowKey: 'id',
        rowClass: (r: unknown) => ({ 'row-selected': (r as Row).id === 2 }),
      },
    })
    // The table's own class API: the class is the caller's, on each row.
    const [alpha, beta] = dataRows(wrapper)
    expect(alpha!.classes()).not.toContain('row-selected')
    expect(beta!.classes()).toContain('row-selected')
  })

  it('applies a static rowClass string to every row', () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id', rowClass: 'zebra' },
    })
    const all = dataRows(wrapper)
    expect(all).toHaveLength(2)
    expect(all.every((row) => row.classes().includes('zebra'))).toBe(true)
  })

  it('renders the empty slot when there are no rows', () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows: [] as Row[], rowKey: 'id' },
      slots: { empty: '<p>Nothing</p>' },
    })
    expect(byText(wrapper, 'Nothing').exists()).toBe(true)
    expect(dataRows(wrapper)).toHaveLength(0)
  })

  it('is not expandable and rows are inert without a #detail slot', async () => {
    const wrapper = mount(DataTable, { props: { columns, rows, rowKey: 'id' } })
    expect(expanders(wrapper)).toEqual([])
    const firstRow = dataRows(wrapper)[0]!
    expect(firstRow.attributes('aria-expanded')).toBeUndefined()
    await firstRow.trigger('click')
    expect(dataRows(wrapper)).toHaveLength(2) // no detail row inserted
  })

  it('toggles an expandable detail row on click when a #detail slot is provided', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id' },
      slots: { detail: `<span>${DETAIL}</span>` },
    })
    // Each row is expandable, and says so.
    expect(expanders(wrapper)).toHaveLength(2)
    expect(expanders(wrapper)[0]!.attributes('aria-expanded')).toBe('false')
    expect(allByText(wrapper, DETAIL)).toHaveLength(0)
    await expanders(wrapper)[0]!.trigger('click')
    expect(allByText(wrapper, DETAIL)).toHaveLength(1)
    await expanders(wrapper)[0]!.trigger('click') // collapse
    expect(allByText(wrapper, DETAIL)).toHaveLength(0)
  })

  it('applies a fixed column width from the column width option', () => {
    const wide: DataColumn[] = [{ key: 'name', label: 'Name', width: '120px' }]
    const wrapper = mount(DataTable, { props: { columns: wide, rows, rowKey: 'id' } })
    expect(byRole(wrapper, 'columnheader', { name: 'Name' }).attributes('style')).toContain(
      'width: 120px',
    )
  })

  it('exposes expandable rows as keyboard-operable buttons with aria-expanded', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id' },
      slots: { detail: `<span>${DETAIL}</span>` },
    })
    // One button per row, reached by Tab.
    const opener = expanders(wrapper)[0]!
    expect(expanders(wrapper)).toHaveLength(2)
    expect((opener.element as HTMLElement).tabIndex).toBe(0)
    expect(opener.attributes('aria-expanded')).toBe('false')
    await opener.trigger('keydown', { key: 'Enter' })
    expect(allByText(wrapper, DETAIL)).toHaveLength(1)
    expect(expanders(wrapper)[0]!.attributes('aria-expanded')).toBe('true')
  })

  it('toggles an expandable row on Space', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id' },
      slots: { detail: `<span>${DETAIL}</span>` },
    })
    await expanders(wrapper)[0]!.trigger('keydown', { key: ' ' })
    expect(allByText(wrapper, DETAIL)).toHaveLength(1)
  })

  it('does not add button semantics to rows without a #detail slot', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, rowKey: 'id' } })
    // Each row stays a row, out of the Tab order, with nothing to expand.
    const tr = dataRows(wrapper)[0]!
    expect(dataRows(wrapper)).toHaveLength(2)
    expect(expanders(wrapper)).toEqual([])
    expect(tr.attributes('tabindex')).toBeUndefined()
    expect(tr.attributes('aria-expanded')).toBeUndefined()
  })

  it('lets clicks on inner cell controls through without toggling the row', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id' },
      slots: {
        'cell-name': '<button type="button">Act</button>',
        detail: `<span>${DETAIL}</span>`,
      },
    })
    await allByRole(wrapper, 'button', { name: 'Act' })[0]!.trigger('click')
    expect(allByText(wrapper, DETAIL)).toHaveLength(0) // row stayed collapsed
  })

  it('does not toggle when a keydown originates from an inner control', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id' },
      slots: {
        'cell-name': '<button type="button">Act</button>',
        detail: `<span>${DETAIL}</span>`,
      },
    })
    await allByRole(wrapper, 'button', { name: 'Act' })[0]!.trigger('keydown', { key: 'Enter' })
    expect(allByText(wrapper, DETAIL)).toHaveLength(0)
  })
})

describe('DataTable opt-in features', () => {
  const many: Row[] = [
    { id: 1, name: 'Ann', count: 1 },
    { id: 2, name: 'Bob', count: 2 },
    { id: 3, name: 'Ann', count: 3 },
    { id: 4, name: 'Cid', count: 4 },
  ]
  const cols: DataColumn[] = [
    { key: 'name', label: 'Name', sortable: true, facetable: true },
    { key: 'count', label: 'Count', sortable: true },
  ]
  const lastView = (w: VueWrapper) => w.emitted('update:view')?.at(-1)?.[0] as DataTableView

  /** Capture the CSV text a call to exportCsv would download. */
  function captureCsv(run: () => void): string {
    let csv = ''
    const OrigBlob = globalThis.Blob
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    globalThis.Blob = class extends OrigBlob {
      constructor(parts: BlobPart[], opts?: BlobPropertyBag) {
        super(parts, opts)
        // exportCsv passes a single string part; capture it without stringifying
        // BlobPart, which could legitimately be a Blob/ArrayBuffer.
        csv = parts.filter((x): x is string => typeof x === 'string').join('')
      }
    } as unknown as typeof Blob
    URL.createObjectURL = () => 'blob:stub'
    URL.revokeObjectURL = () => undefined
    try {
      run()
    } finally {
      globalThis.Blob = OrigBlob
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
    return csv
  }
  const exportFrom = (w: VueWrapper, name?: string): string =>
    captureCsv(() => (w.vm as unknown as { exportCsv: (n?: string) => void }).exportCsv(name))

  // -- grouping ---------------------------------------------------------------
  it('group-by keeps rows sharing a value contiguous while sorting within them', async () => {
    const wrapper = mount(DataTable, {
      props: { columns: cols, rows: many, rowKey: 'id', groupBy: 'name' },
    })
    expect(names(wrapper)).toEqual(['Ann', 'Ann', 'Bob', 'Cid'])
    // Sorting by count must not scatter the two Anns.
    await sortBy(byRole(wrapper, 'columnheader', { name: 'Count' }))
    expect(names(wrapper)).toEqual(['Ann', 'Ann', 'Bob', 'Cid'])
    const counts = dataRows(wrapper).map((row) => cells(row)[1]!.text())
    expect(counts.slice(0, 2)).toEqual(['1', '3'])
  })

  // -- selection --------------------------------------------------------------
  it('selectable renders a checkbox column and toggles a row key', async () => {
    const wrapper = mount(DataTable, {
      props: { columns: cols, rows: many, rowKey: 'id', selectable: true, selected: [] },
    })
    expect(headers(wrapper)).toHaveLength(3)
    // A box in each row, which is that row's.
    const boxes = dataRows(wrapper).map((row) => byRole(row, 'checkbox'))
    expect(boxes).toHaveLength(4)
    await boxes[1]!.trigger('change')
    expect(wrapper.emitted('update:selected')?.at(-1)?.[0]).toEqual([2])
  })

  it('the header checkbox selects every FILTERED row, not just the page', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: cols,
        rows: many,
        rowKey: 'id',
        selectable: true,
        selected: [],
        filter: 'ann',
        pageSize: 1,
      },
    })
    // One row on screen, but two match the filter.
    expect(dataRows(wrapper)).toHaveLength(1)
    const headerRow = closestRole(wrapper, headers(wrapper)[0]!, 'row')
    await byRole(headerRow, 'checkbox').trigger('change')
    expect(wrapper.emitted('update:selected')?.at(-1)?.[0]).toEqual([1, 3])
  })

  // -- faceted filters --------------------------------------------------------
  it('reports facet values with counts for a facetable column', () => {
    const wrapper = mount(DataTable, { props: { columns: cols, rows: many, rowKey: 'id' } })
    expect(lastView(wrapper).facets.name).toEqual([
      { value: 'Ann', count: 2 },
      { value: 'Bob', count: 1 },
      { value: 'Cid', count: 1 },
    ])
  })

  it('column-filters narrow the rows by exact value', () => {
    const wrapper = mount(DataTable, {
      props: { columns: cols, rows: many, rowKey: 'id', columnFilters: { name: 'Ann' } },
    })
    expect(dataRows(wrapper)).toHaveLength(2)
    expect(lastView(wrapper).total).toBe(2)
  })

  // -- resizing ---------------------------------------------------------------
  it('resizable renders a grip per column, and only then', () => {
    const plain = mount(DataTable, { props: { columns: cols, rows: many, rowKey: 'id' } })
    expect(allByRole(plain, 'separator')).toHaveLength(0)

    const wrapper = mount(DataTable, {
      props: { columns: cols, rows: many, rowKey: 'id', resizable: true },
    })
    // A column edge to drag, one per column, each named for its column.
    const grips = allByRole(wrapper, 'separator')
    expect(grips).toHaveLength(2)
    expect(grips.map((g) => g.attributes('aria-label'))).toEqual([
      expect.stringContaining('Name'),
      expect.stringContaining('Count'),
    ])
  })

  it('resizable does not re-lay-out columns until one is actually dragged', () => {
    // Guards the trap in making a table resizable: reading TanStack's size
    // eagerly pins every unsized column to its 150px default, silently
    // reflowing tables nobody touched. Declared widths must survive, and
    // undeclared ones must stay auto.
    const sized: DataColumn[] = [
      { key: 'name', label: 'Name', width: '80px' },
      { key: 'count', label: 'Count' },
    ]
    const wrapper = mount(DataTable, {
      props: { columns: sized, rows: many, rowKey: 'id', resizable: true },
    })
    const th = headers(wrapper)
    expect(th[0]!.attributes('style')).toContain('80px')
    expect(th[1]!.attributes('style')).toBeUndefined()
  })

  it('a click on the resize grip does not sort the column', async () => {
    const wrapper = mount(DataTable, {
      props: { columns: cols, rows: many, rowKey: 'id', resizable: true },
    })
    await allByRole(wrapper, 'separator')[0]!.trigger('click')
    expect(wrapper.find(SORT_ICON).exists()).toBe(false)
  })

  // -- CSV --------------------------------------------------------------------
  it('exportCsv writes every filtered row in sort order, not just the page', () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: cols,
        rows: many,
        rowKey: 'id',
        filter: 'ann',
        pageSize: 1,
        defaultSort: { key: 'count', dir: 'desc' as const },
      },
    })
    const lines = exportFrom(wrapper, 'rows').replace(/^﻿/, '').trim().split('\r\n')
    expect(lines[0]).toBe('Name,Count')
    // Both matching rows, descending by count - despite pageSize 1.
    expect(lines.slice(1)).toEqual(['Ann,3', 'Ann,1'])
  })

  it('exportCsv quotes fields containing a comma or quote', () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }] as DataColumn[],
        rows: [{ id: 1, name: 'Last, First "Nick"', count: 0 }],
        rowKey: 'id',
      },
    })
    expect(exportFrom(wrapper)).toContain('"Last, First ""Nick"""')
  })

  it('exportCsv neutralizes cells that a spreadsheet would run as a formula', () => {
    // Excel and Sheets evaluate a cell starting with = + - @ (or a tab/CR). The
    // stamp log and garapon draw log both export participant names typed by the
    // public, so an unneutralized export runs whatever they typed in the
    // spreadsheet of whichever staff member opened it.
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }] as DataColumn[],
        rows: [
          { id: 1, name: '=HYPERLINK("http://evil.test","click")', count: 0 },
          { id: 2, name: '+1234', count: 0 },
          { id: 3, name: '-cmd', count: 0 },
          { id: 4, name: '@SUM(A1)', count: 0 },
          { id: 5, name: 'Aria Fairwind', count: 0 },
        ],
        rowKey: 'id',
      },
    })
    const csv = exportFrom(wrapper)
    for (const lead of ['=', '+', '-', '@']) {
      expect(csv).not.toContain(`
${lead}`)
      expect(csv).not.toContain(`"${lead}`)
    }
    // The text itself is preserved, just prefixed so it is not evaluated.
    expect(csv).toContain(`'=HYPERLINK`)
    expect(csv).toContain(`'+1234`)
    // An ordinary name is untouched.
    expect(csv).toContain('Aria Fairwind')
    expect(csv).not.toContain("'Aria Fairwind")
  })

  it('exportCsv leaves out columns marked noExport', () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'count', label: 'Count', noExport: true },
        ] as DataColumn[],
        rows: [{ id: 1, name: 'Ann', count: 7 }],
        rowKey: 'id',
      },
    })
    const csv = exportFrom(wrapper)
    expect(csv).toContain('Name')
    expect(csv).not.toContain('Count')
    expect(csv).not.toContain('7')
  })
})

describe('DataTable accessibility', () => {
  const withActions: DataColumn[] = [...columns, { key: 'actions', label: '', align: 'right' }]

  it('has nothing axe flags, sorted and with a row-actions column', async () => {
    const wrapper = mount(DataTable, {
      props: { columns: withActions, rows, rowKey: 'id', defaultSort: { key: 'name', dir: 'asc' } },
      slots: { 'cell-actions': '<button type="button">Delete</button>' },
    })
    // The trailing column draws no label, and is named for assistive technology alone.
    const actions = headers(wrapper).at(-1)!
    expect(byRole(wrapper, 'columnheader', { name: 'Actions' }).element).toBe(actions.element)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('has nothing axe flags when selectable and resizable', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id', selectable: true, selected: [1], resizable: true },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('has nothing axe flags with a detail row open', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, rowKey: 'id' },
      slots: { detail: '<span>Details</span>' },
    })
    await expanders(wrapper)[0]!.trigger('click')
    expect(allByText(wrapper, 'Details')).toHaveLength(1)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('has nothing axe flags with no rows', async () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows: [], rowKey: 'id' },
      slots: { empty: '<p>Nothing here yet.</p>' },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
