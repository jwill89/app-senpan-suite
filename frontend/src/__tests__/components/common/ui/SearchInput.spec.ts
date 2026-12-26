import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import { axeFindings } from '@/__tests__/axe'
import { controlLabeled } from '@/__tests__/labels'

const box = (modelValue = '') =>
  mount(SearchInput, { props: { modelValue, label: 'Search patterns' } })

describe('SearchInput', () => {
  it('is a search box named by the label over it', () => {
    const input = controlLabeled(box('hello'), 'Search patterns')
    expect(input.attributes('type')).toBe('search')
    expect((input.element as HTMLInputElement).value).toBe('hello')
  })

  it('hands back what is typed', async () => {
    const wrapper = box()
    await wrapper.get('input').setValue('abc')
    expect(wrapper.emitted('update:modelValue')).toEqual([['abc']])
  })

  it('has nothing axe flags', async () => {
    expect(await axeFindings(box('hello').element)).toEqual([])
  })
})
