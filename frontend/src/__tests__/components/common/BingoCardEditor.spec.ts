import { describe, it, expect } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import BingoCardEditor from '@/components/common/BingoCardEditor.vue'
import { emptyNumberBoard } from '@/lib/constants'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, byText } from '@/__tests__/queries'

/**
 * The B1 cell, by the name it reads. Its out-of-range state is drawn by a class alone (the
 * input sets no aria-invalid), so the two invalid checks below read that class off it.
 */
function firstCell(w: VueWrapper) {
  return byRole(w, 'spinbutton', { name: 'Column B, row 1' })
}

function isFlaggedInvalid(w: VueWrapper): boolean {
  return firstCell(w).classes().includes('bingo-card-editor__cell--invalid')
}

describe('BingoCardEditor', () => {
  it('renders 24 number inputs and a FREE center', () => {
    const w = mount(BingoCardEditor, { props: { modelValue: emptyNumberBoard() } })
    expect(allByRole(w, 'spinbutton')).toHaveLength(24)
    expect(byText(w, 'FREE').text()).toBe('FREE')
  })

  it('emits an updated board when a cell changes', async () => {
    const w = mount(BingoCardEditor, { props: { modelValue: emptyNumberBoard() } })
    await firstCell(w).setValue('7')
    const emitted = w.emitted('update:modelValue')
    expect(emitted).toBeTruthy()
    const board = emitted!.at(-1)![0] as number[][]
    expect(board[0]![0]).toBe(7)
  })

  it('Generate Random emits a fully-filled board with a FREE center', async () => {
    const w = mount(BingoCardEditor, { props: { modelValue: emptyNumberBoard() } })
    await byRole(w, 'button', { name: 'Generate Random' }).trigger('click')
    const board = w.emitted('update:modelValue')!.at(-1)![0] as number[][]
    expect(board[2]![2]).toBe(0)
    expect(board.flat().filter((n) => n !== 0)).toHaveLength(24)
  })

  it('flags an out-of-range cell as invalid', () => {
    const board = emptyNumberBoard()
    board[0]![0] = 99 // out of the B (1-15) range
    const w = mount(BingoCardEditor, { props: { modelValue: board } })
    expect(isFlaggedInvalid(w)).toBe(true)
  })

  it('has nothing axe flags, empty or with an invalid cell', async () => {
    const empty = mount(BingoCardEditor, { props: { modelValue: emptyNumberBoard() } })
    expect(await axeFindings(empty.element)).toEqual([])

    const board = emptyNumberBoard()
    board[0]![0] = 99
    const invalid = mount(BingoCardEditor, { props: { modelValue: board } })
    expect(isFlaggedInvalid(invalid)).toBe(true)
    expect(await axeFindings(invalid.element)).toEqual([])
  })
})
