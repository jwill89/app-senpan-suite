import { afterEach, describe, it, expect } from 'vitest'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ChangelogModal from '@/components/admin/ChangelogModal.vue'
import { changelog } from '@/lib/changelog'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, byText, closestRole, hasRole, nameOf } from '@/__tests__/queries'

// Structural/navigation checks against the real parsed CHANGELOG.md (via the
// virtual:changelog plugin). Text rendered through markdown-it loads async and is
// not asserted here; the rail, badges, and install steps render synchronously.

enableAutoUnmount(afterEach)

async function open(component: 'app' | 'plugin') {
  const wrapper = mount(ChangelogModal, { props: { component }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

/** The changelog dialog, found in the page: the component kit draws a dialog in a portal. */
const dialog = () => byRole(new DOMWrapper(document.body), 'dialog')

/** The rail's items: buttons today, which the kit may draw as tabs or links. */
const RAIL_ITEM = ['button', 'tab', 'link'] as const
const rail = () => byRole(dialog(), ['navigation', 'tablist'], { name: 'Versions' })
const railItems = () => allByRole(rail(), RAIL_ITEM)
const INSTALL = 'How to install'
const versionItems = () => railItems().filter((item) => nameOf(item) !== INSTALL)
/** Whether a rail item is the one shown: `aria-current` today, `aria-selected` as a tab. */
const isCurrent = (item: DOMWrapper<Element>) =>
  item.attributes('aria-current') === 'true' || item.attributes('aria-selected') === 'true'

/** The release shown: its entry, an article titled by its version. */
const entry = () => byRole(dialog(), 'article')
const entryTitle = () => nameOf(allByRole(entry(), 'heading', { level: 3 })[0]!)

const INSTALL_HEADING = 'Installing the plugin (Dalamud)'

describe('ChangelogModal', () => {
  it('lists every version and shows the latest release with labeled groups', async () => {
    await open('app')
    const versions = changelog.app.entries

    // One rail item per version (the app has no install item).
    expect(railItems()).toHaveLength(versions.length)

    // Opens on the newest release, with its change-group badges (Added/Changed/...).
    expect(entryTitle()).toContain(`v${versions[0]!.version}`)
    // The group labels are plain text, neither headings nor anything else a role or name
    // reaches, so only their class finds them.
    const badges = entry()
      .findAll('.changelog-badge')
      .map((b) => b.text())
    expect(badges.length).toBeGreaterThan(0)
    // Badges are the newest release's actual change-group labels - don't hardcode one
    // (a Changed/Fixed-only release has no "Added" group).
    expect(badges).toEqual(versions[0]!.groups.map((g) => g.label))
  })

  it('navigates to an older version when its rail item is clicked', async () => {
    await open('app')
    const versions = changelog.app.entries
    expect(railItems().map(isCurrent).slice(0, 2)).toEqual([true, false])
    // Click the second-newest version.
    await railItems()[1]!.trigger('click')
    expect(entryTitle()).toContain(`v${versions[1]!.version}`)
    expect(railItems().filter(isCurrent).map(nameOf)).toEqual([nameOf(railItems()[1]!)])
  })

  it('opens the plugin on a distinct install view with the copyable repo URL', async () => {
    await open('plugin')

    // The install rail item exists and the install view is shown by default.
    expect(hasRole(rail(), RAIL_ITEM, { name: INSTALL })).toBe(true)
    expect(railItems().filter(isCurrent).map(nameOf)).toEqual([INSTALL])
    expect(hasRole(dialog(), 'heading', { name: INSTALL_HEADING })).toBe(true)
    expect(dialog().text()).toContain('https://apps.senpan.cafe/plugin/pluginmaster.json')
    // Numbered steps render (from PLUGIN_INSTALL_STEPS), not dumped as prose.
    const steps = closestRole(dialog(), byText(dialog(), 'Generate an access token'), 'list')
    expect(allByRole(steps, 'listitem').length).toBeGreaterThan(0)
    expect(dialog().text()).toContain('Generate an access token')

    // Selecting a version switches away from the install view to that release.
    expect(hasRole(dialog(), 'article')).toBe(false)
  })

  it('switches from the plugin install view to a version', async () => {
    await open('plugin')
    // First non-install rail item = newest plugin version.
    await versionItems()[0]!.trigger('click')
    expect(railItems().filter(isCurrent).map(nameOf)).toEqual([nameOf(versionItems()[0]!)])
    expect(hasRole(dialog(), 'heading', { name: INSTALL_HEADING })).toBe(false)
    expect(hasRole(dialog(), 'article')).toBe(true)
    expect(entryTitle()).toContain(`v${changelog.plugin.latest}`)
  })

  it('has nothing axe flags on a version or on the install view', async () => {
    const app = await open('app')
    expect(await axeFindings(app.element)).toEqual([])
    app.unmount()
    const plugin = await open('plugin')
    expect(await axeFindings(plugin.element)).toEqual([])
  })
})
