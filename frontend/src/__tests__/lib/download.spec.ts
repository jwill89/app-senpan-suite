import { describe, it, expect, vi, afterEach } from 'vitest'
import { dispositionFileName, triggerDownload } from '@/lib/download'

describe('dispositionFileName()', () => {
  it('prefers the UTF-8 name, decoded', () => {
    expect(
      dispositionFileName(
        `attachment; filename="Commission Request.csv"; filename*=UTF-8''Caf%C3%A9%20Orders.csv`,
      ),
    ).toBe('Café Orders.csv')
  })

  it('falls back to the plain name, quoted or not', () => {
    expect(dispositionFileName('attachment; filename="a \\"b\\".xlsx"')).toBe('a "b".xlsx')
    expect(dispositionFileName('attachment; filename=plain.csv')).toBe('plain.csv')
    expect(dispositionFileName(`attachment; filename*=UTF-8''%E0%A4%A; filename=ok.csv`)).toBe(
      'ok.csv',
    )
  })

  it('is null without a name', () => {
    expect(dispositionFileName(null)).toBeNull()
    expect(dispositionFileName('attachment')).toBeNull()
    expect(dispositionFileName('attachment; filename=""')).toBeNull()
  })
})

describe('triggerDownload()', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('clicks a link to the blob under its name, then lets the URL go later', () => {
    vi.useFakeTimers()
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('r.csv')
      expect(this.isConnected).toBe(true)
    })
    triggerDownload(new Blob(['x']), 'r.csv')
    expect(click).toHaveBeenCalledOnce()
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
    expect(document.querySelector('a[download]')).toBeNull()
  })
})
