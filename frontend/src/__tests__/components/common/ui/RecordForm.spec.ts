import { describe, it, expect, afterEach } from 'vitest'
import { h } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import { byRole } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

function mountForm(props: Record<string, unknown> = {}) {
  return mount(RecordForm, {
    props: {
      title: 'New Walk',
      icon: ['fad', 'ticket'],
      form: { title: '' },
      saveLabel: 'Save Walk',
      saving: false,
      problems: {},
      ...props,
    },
    // A form of its own inside, as the Markdown editor's link bar is.
    slots: {
      default: ({ problems }: { problems: Partial<Record<string, string>> }) => [
        h('p', problems.title ?? ''),
        h('form', { onSubmit: (event: Event) => event.preventDefault() }),
      ],
    },
    attachTo: document.body,
  })
}

describe('RecordForm', () => {
  it('is saved by its Save alone, not by a form inside it', async () => {
    const wrapper = mountForm()
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('save')).toBeUndefined()
    await byRole(wrapper, 'button', { name: 'Save Walk' }).trigger('click')
    expect(wrapper.emitted('save')).toHaveLength(1)
  })

  it('tells its fields what is wrong only once Save is pressed', async () => {
    const wrapper = mountForm({ problems: { title: 'Give it a title.' } })
    expect(wrapper.text()).not.toContain('Give it a title.')
    await byRole(wrapper, 'button', { name: 'Save Walk' }).trigger('click')
    expect(wrapper.emitted('save')).toBeUndefined()
    expect(wrapper.text()).toContain('Give it a title.')
    expect(wrapper.text()).toContain('Something is missing')
  })

  it('saves once, however often it is pressed while saving', async () => {
    const wrapper = mountForm({ saving: true })
    await byRole(wrapper, 'button', { name: /^Sav/ }).trigger('click')
    expect(wrapper.emitted('save')).toBeUndefined()
  })

  it('goes back by Back or by Cancel', async () => {
    const wrapper = mountForm()
    await byRole(wrapper, 'button', { name: 'Back' }).trigger('click')
    await byRole(wrapper, 'button', { name: 'Cancel' }).trigger('click')
    expect(wrapper.emitted('cancel')).toHaveLength(2)
  })
})
