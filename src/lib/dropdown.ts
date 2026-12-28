/**
 * Shared behaviour for every themed dropdown on the site: the version switcher, the theme picker
 * and the package-catalogue filters. One implementation, so they all open, close and answer the
 * keyboard the same way. Their look lives in src/styles/dropdown.css.
 *
 * Why not native `<select>` lists: an open `<select>` is drawn by the operating system (a grey box
 * with a bright blue highlight), so it can't follow the site's cream/ink theme or animate.
 *
 * Markup contract (see SelectMenu.astro and VersionSwitcher.astro):
 *
 * ```html
 * <div data-dd>
 *   <button data-dd-button aria-expanded="false" aria-controls="menu-id">…</button>
 *   <ul data-dd-menu id="menu-id">
 *     <li><a data-dd-item href="…">…</a></li>                         <!-- navigation menu -->
 *     <li data-dd-item role="option" tabindex="-1" data-value="…">…</li> <!-- listbox -->
 *   </ul>
 * </div>
 * ```
 *
 * Two patterns share it:
 * - a navigation menu (version switcher): a disclosure over plain links, which navigate themselves;
 * - a listbox (theme picker, filters): `role="option"` items; picking one calls `onChoose`.
 *
 * Keyboard: Enter/Space or ArrowDown/ArrowUp on the button opens the list and focuses the current
 * item; arrows, Home and End move; Enter/Space picks an option; Escape closes and returns focus to
 * the button; Tab, a click outside or focus leaving closes it. The open state is the `data-open`
 * attribute on the root, which the CSS animates.
 */

/** Hooks a dropdown needs from the code that owns it. */
export interface DropdownHandlers {
  /**
   * Called when a listbox option is picked (click, Enter or Space). Navigation links need no
   * handler: they follow their `href`.
   */
  readonly onChoose?: (item: HTMLElement) => void
}

/** Where focus goes when the list opens or closes. */
type FocusTarget = 'current' | 'button' | 'none'

/** True for the item that marks the current choice (the selected option or the current page). */
const isCurrent = (item: HTMLElement): boolean =>
  item.getAttribute('aria-selected') === 'true' || item.getAttribute('aria-current') === 'page'

/**
 * Wires one dropdown. Safe to call once per root; a root missing its button or list is skipped
 * (fail closed: the control just stays inert rather than throwing on the page).
 */
export function wireDropdown(root: HTMLElement, handlers: DropdownHandlers = {}): void {
  const button = root.querySelector<HTMLButtonElement>('[data-dd-button]')
  const menu = root.querySelector<HTMLElement>('[data-dd-menu]')
  if (button === null || menu === null || root.dataset['ddWired'] === 'true') return
  root.dataset['ddWired'] = 'true'

  const items = (): HTMLElement[] => [...menu.querySelectorAll<HTMLElement>('[data-dd-item]')]
  const isOpen = (): boolean => button.getAttribute('aria-expanded') === 'true'

  const setOpen = (open: boolean, focus: FocusTarget = 'none'): void => {
    button.setAttribute('aria-expanded', String(open))
    root.toggleAttribute('data-open', open)
    if (open && focus === 'current') {
      const all = items()
      ;(all.find(isCurrent) ?? all[0])?.focus({ preventScroll: true })
    } else if (!open && focus === 'button') {
      button.focus()
    }
  }

  const choose = (item: HTMLElement): void => {
    if (item.getAttribute('role') !== 'option') return
    handlers.onChoose?.(item)
    setOpen(false, 'button')
  }

  button.addEventListener('click', () => setOpen(!isOpen(), 'current'))
  button.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true, 'current')
    }
  })

  menu.addEventListener('keydown', (event) => {
    const all = items()
    const index = all.indexOf(document.activeElement as HTMLElement)
    const move = (to: number): void => {
      event.preventDefault()
      all[(to + all.length) % all.length]?.focus()
    }
    if (event.key === 'ArrowDown') move(index + 1)
    else if (event.key === 'ArrowUp') move(index - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(all.length - 1)
    else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false, 'button')
    } else if ((event.key === 'Enter' || event.key === ' ') && index >= 0) {
      const item = all[index]
      if (item?.getAttribute('role') === 'option') {
        event.preventDefault()
        choose(item)
      }
    }
  })

  menu.addEventListener('click', (event) => {
    const item = (event.target as Element | null)?.closest<HTMLElement>('[data-dd-item]')
    if (item !== null && item !== undefined && menu.contains(item)) choose(item)
  })

  document.addEventListener('click', (event) => {
    if (isOpen() && !root.contains(event.target as Node)) setOpen(false)
  })
  root.addEventListener('focusout', (event) => {
    if (isOpen() && !root.contains(event.relatedTarget as Node | null)) setOpen(false)
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) setOpen(false, 'button')
  })
}

/**
 * Brings a SelectMenu's visible parts in line with its hidden native `<select>`: which option
 * shows in the button, which one is `aria-selected`, and the button's accessible name. Call it
 * after changing `select.value` from code (setting `value` fires no event).
 */
export function syncSelectMenu(root: HTMLElement): void {
  const select = root.querySelector<HTMLSelectElement>('select')
  const button = root.querySelector<HTMLButtonElement>('[data-dd-button]')
  if (select === null || button === null) return
  const value = select.value
  for (const current of root.querySelectorAll<HTMLElement>('[data-dd-current]')) {
    current.hidden = current.dataset['value'] !== value
  }
  for (const item of root.querySelectorAll<HTMLElement>('[data-dd-item]')) {
    item.setAttribute('aria-selected', String(item.dataset['value'] === value))
  }
  const label = select.selectedOptions[0]?.textContent?.trim() ?? value
  button.setAttribute('aria-label', `${root.dataset['ddLabel'] ?? ''}: ${label}`)
}
