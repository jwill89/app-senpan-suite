import { describe, it, expect, afterEach } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import WebhookForm from '@/components/admin/WebhookForm.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

const HOOK = 'https://discord.com/api/webhooks/1/abc'

enableAutoUnmount(afterEach)

const open = (url = HOOK) =>
  mount(WebhookForm, {
    props: { system: 'Tea Rooms', note: 'Every room is posted there.', url, saving: false },
    attachTo: document.body,
  })

describe('WebhookForm', () => {
  it('opens on the webhook saved now, and hands back the one typed', async () => {
    const wrapper = open()
    expect(hasRole(wrapper, 'heading', { name: 'Tea Rooms Webhook' })).toBe(true)
    expect(wrapper.text()).toContain('Every room is posted there.')
    const box = byRole(wrapper, 'textbox', { name: 'Discord Webhook' })
    expect((box.element as HTMLInputElement).value).toBe(HOOK)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await box.setValue(`${HOOK}d`)
    await byRole(wrapper, 'button', { name: 'Save Webhook' }).trigger('click')
    await flushPromises()
    expect(wrapper.emitted('save')).toEqual([[`${HOOK}d`]])
  })

  it('takes the webhook off with an empty box', async () => {
    const wrapper = open()
    await byRole(wrapper, 'textbox', { name: 'Discord Webhook' }).setValue('')
    await byRole(wrapper, 'button', { name: 'Save Webhook' }).trigger('click')
    await flushPromises()
    expect(wrapper.emitted('save')).toEqual([['']])
  })

  it('goes back without saving', async () => {
    const wrapper = open()
    await byRole(wrapper, 'button', { name: 'Cancel' }).trigger('click')
    await flushPromises()
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('save')).toBeUndefined()
  })
})
