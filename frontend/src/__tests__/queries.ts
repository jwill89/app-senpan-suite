import axe from 'axe-core'
import type { DOMWrapper, VueWrapper } from '@vue/test-utils'

/**
 * Finding elements the way a person using a screen reader does: by role and accessible name,
 * worked out by axe (already the specs' accessibility check), never by Senpan's own classes,
 * so a spec passes whatever the markup is built from, the component kit's included. Like
 * Testing Library's queries, they skip what is hidden from assistive technology unless asked.
 */

type Scope = VueWrapper | DOMWrapper<Element>

/** The parts of axe's commons the queries use, which its type declarations leave out. */
interface AxeCommons {
  aria: { getRole: (node: Element) => string | null }
  dom: { isVisibleToScreenReaders: (node: Element) => boolean }
  text: { accessibleText: (node: Element) => string }
}

const commons = axe.commons as unknown as AxeCommons

export interface RoleOptions {
  /** The accessible name: a string matches it whole (spaces trimmed), a pattern anywhere. */
  name?: string | RegExp
  /** A heading's level. */
  level?: number
  /** Count what is hidden from assistive technology too. */
  hidden?: boolean
}

/** Text whitespace folded, as a name or a visible string reads. */
function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function matches(text: string, wanted: string | RegExp): boolean {
  return typeof wanted === 'string' ? squash(text) === squash(wanted) : wanted.test(text)
}

/**
 * Runs `read` with axe's tree built over the document the scope is in. A wrapper mounted
 * without `attachTo` sits outside the document, where an `id` reference leads nowhere, so its
 * tree is put in the body for the read and taken out again after, as `axeFindings` does.
 */
function withTree<T>(scope: Scope, read: () => T): T {
  let detached: Node | null = null
  if (!scope.element.isConnected) {
    let top: Node = scope.element
    while (top.parentNode) {
      top = top.parentNode
    }
    detached = top
    document.body.appendChild(top)
  }
  axe.setup(document.documentElement)
  try {
    return read()
  } finally {
    axe.teardown()
    if (detached) {
      document.body.removeChild(detached)
    }
  }
}

/**
 * An element's accessible name, by axe, or by its `<label>` where axe finds none: axe doesn't
 * read one on a button, which is what the kit's select is, though every browser does.
 */
function accessibleName(element: Element): string {
  const name = commons.text.accessibleText(element)
  if (name || !(element instanceof HTMLButtonElement)) {
    return name
  }
  return [...element.labels].map((label) => commons.text.accessibleText(label)).join(' ')
}

function headingLevel(element: Element): number | null {
  const aria = element.getAttribute('aria-level')
  if (aria) {
    return Number(aria)
  }
  const tag = /^h([1-6])$/i.exec(element.tagName)
  return tag ? Number(tag[1]) : null
}

/**
 * A role, or several where the component kit draws a thing in another role than Senpan's own
 * piece does (a nav item that is a button today and a link in the kit): either is the thing.
 */
export type Role = string | readonly string[]

function hasOneOf(element: Element, role: Role): boolean {
  const own = commons.aria.getRole(element)
  return own !== null && (typeof role === 'string' ? own === role : role.includes(own))
}

function filterByRole(
  candidates: DOMWrapper<Element>[],
  role: Role,
  options: RoleOptions,
): DOMWrapper<Element>[] {
  return candidates.filter(({ element }) => {
    if (!hasOneOf(element, role)) {
      return false
    }
    if (!options.hidden && !commons.dom.isVisibleToScreenReaders(element)) {
      return false
    }
    if (options.level !== undefined && headingLevel(element) !== options.level) {
      return false
    }
    return options.name === undefined || matches(accessibleName(element), options.name)
  })
}

/**
 * The scope and everything in it, in document order. A wrapper's `findAll` may list its own
 * root, and a component whose root is a `v-if` that is false has a comment for one, which is
 * left out.
 */
function everything(scope: Scope): DOMWrapper<Element>[] {
  const inside = scope.findAll('*').filter(({ element }) => element !== scope.element)
  const root = scope as DOMWrapper<Element>
  return root.element.nodeType === Node.ELEMENT_NODE ? [root, ...inside] : inside
}

/** Every element in the scope (the scope's own root included) with `role`, as `options` asks. */
export function allByRole(
  scope: Scope,
  role: Role,
  options: RoleOptions = {},
): DOMWrapper<Element>[] {
  return withTree(scope, () => filterByRole(everything(scope), role, options))
}

function describe(role: Role, options: RoleOptions): string {
  const name = options.name === undefined ? '' : ` named ${String(options.name)}`
  const level = options.level === undefined ? '' : ` at level ${String(options.level)}`
  return `${String(role)}${name}${level}`
}

/** The one element with `role` in the scope; fails when there is none or more than one. */
export function byRole(scope: Scope, role: Role, options: RoleOptions = {}): DOMWrapper<Element> {
  return withTree(scope, () => {
    const candidates = everything(scope)
    const found = filterByRole(candidates, role, options)
    if (found.length !== 1) {
      const names = filterByRole(candidates, role, { hidden: options.hidden }).map(({ element }) =>
        JSON.stringify(squash(accessibleName(element))),
      )
      throw new Error(
        `Found ${String(found.length)} ${describe(role, options)}; the ${String(role)}s here are named ${names.join(', ') || '(none)'}`,
      )
    }
    return found[0]!
  })
}

/** Whether the scope holds an element with `role`, as `options` asks. */
export function hasRole(scope: Scope, role: Role, options: RoleOptions = {}): boolean {
  return allByRole(scope, role, options).length > 0
}

/** The accessible name of an element, as a screen reader announces it. */
export function nameOf(target: Scope): string {
  return withTree(target, () => squash(accessibleName(target.element)))
}

/**
 * The innermost elements whose own text reads `text` (a string matched whole, folded, or a
 * pattern), as a person finds a line on the page: the deepest element holding all of it.
 */
export function allByText(scope: Scope, text: string | RegExp): DOMWrapper<Element>[] {
  const all = everything(scope).filter(
    ({ element }) => element.tagName !== 'SCRIPT' && element.tagName !== 'STYLE',
  )
  const hits = all.filter(({ element }) => matches(element.textContent, text))
  return hits.filter(
    ({ element }) =>
      !hits.some((other) => other.element !== element && element.contains(other.element)),
  )
}

/** The one innermost element reading `text`; fails when there is none or more than one. */
export function byText(scope: Scope, text: string | RegExp): DOMWrapper<Element> {
  const found = allByText(scope, text)
  if (found.length !== 1) {
    throw new Error(`Found ${String(found.length)} elements reading ${String(text)}`)
  }
  return found[0]!
}

/**
 * The nearest ancestor of `inner` (or `inner` itself) with `role`, as a person reads which
 * row, dialog or region a line belongs to.
 */
export function closestRole(
  scope: Scope,
  inner: DOMWrapper<Element>,
  role: Role,
): DOMWrapper<Element> {
  const ancestors = everything(scope).filter(({ element }) => element.contains(inner.element))
  const found = withTree(scope, () => ancestors.filter(({ element }) => hasOneOf(element, role)))
  // findAll lists in document order, so the last ancestor is the nearest.
  const nearest = found.at(-1)
  if (!nearest) {
    throw new Error(`Nothing around that element has the role ${String(role)}`)
  }
  return nearest
}

/**
 * What a disclosure control shows and hides: the element its `aria-controls` names, as a
 * screen reader follows it from a folding section's heading to its items.
 */
export function controlledBy(scope: Scope, control: DOMWrapper<Element>): DOMWrapper<Element> {
  const id = control.attributes('aria-controls')
  if (!id) {
    throw new Error(`${nameOf(control) || 'That control'} controls nothing (no aria-controls)`)
  }
  const controlled = scope.find(`#${CSS.escape(id)}`)
  if (!controlled.exists()) {
    throw new Error(`${nameOf(control) || 'That control'} controls #${id}, which is not here`)
  }
  return controlled
}
