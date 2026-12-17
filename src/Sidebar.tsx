import {
  useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent,
  type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ArrowDown, ArrowUp, Check, EyeOff, FolderOpen, ImagePlus, Pencil, Plus, SlidersHorizontal, Trash2,
} from 'lucide-react'
import { imageStyle, type Appearance } from './appearance'
import type { Item } from './library'
import { CollectionPreview } from './CollectionPreview'
import { filters, readTypes, shortcut, types, type TypeKey } from './sidebarPresets'
import './sidebar.css'

export { filters, matchesType } from './sidebarPresets'

type Props = {
  hidden: boolean
  items: Item[]
  filter: string
  en: boolean
  collections: string[]
  onFilter: (key: string) => void
  onSettings: () => void
  onCreate: (name: string) => void
  onManage: (name: string, nextName: string | null) => Promise<boolean>
  covers: Map<string, Appearance>
  itemCovers: Map<string, Appearance>
  onCover: (name: string) => void
  typeCovers: Map<string, Appearance>
  onTypeCover: (key: string) => void
  onReorder: (names: string[]) => void
}

type Target = { kind: 'folder'; folder: string } | { kind: 'type'; key: TypeKey } | { kind: 'types' }
type SidebarMenu = Target & { trigger: HTMLButtonElement; x: number; y: number }
type CollectionAction = { folder: string; kind: 'rename' | 'delete' }
type TypeLayout = {
  rows: Map<HTMLElement, { top: number; opacity: number }>
  key: TypeKey
  entering: boolean
  ghost?: HTMLButtonElement
  opacity?: number
  top?: number
}

function reordered(names: string[], from: number, to: number) {
  const next = [...names]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

// Translate the existing buttons. Native HTML drop is reserved for incoming materials.
function beginReorder(event: ReactPointerEvent<HTMLButtonElement>, names: string[], commit: Props['onReorder']) {
  if (!event.isPrimary || event.button !== 0 || event.pointerType === 'touch' || names.length < 2) return
  const row = event.currentTarget
  const pane = row.parentElement!
  const rows = Array.from(pane.querySelectorAll<HTMLButtonElement>(row.dataset.type ? '[data-type]' : '[data-drop-folder]'))
  const from = rows.indexOf(row)
  const startY = event.clientY
  const startScroll = pane.scrollTop
  const pointer = event.pointerId
  const step = rows[1].offsetTop - rows[0].offsetTop
  const events = new AbortController()
  const { signal } = events
  let moving = false
  let frame = 0
  let index = from
  let x = event.clientX
  let y = startY

  function position() {
    const rect = pane.getBoundingClientRect()
    const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    if (inside) {
      if (y < rect.top + 36) pane.scrollTop -= 8
      if (y > rect.bottom - 36) pane.scrollTop += 8
    }
    const delta = inside ? y - startY + pane.scrollTop - startScroll : 0
    const offset = Math.max(-from * step, Math.min(delta, (rows.length - 1 - from) * step))
    row.style.transform = 'translateY(' + offset + 'px)'
    const next = from + Math.round(offset / step)
    if (next === index) return
    index = next
    rows.forEach((node, i) => {
      if (i === from) return
      const shift = i > from && i <= index ? -step : i < from && i >= index ? step : 0
      node.style.transform = shift ? 'translateY(' + shift + 'px)' : ''
    })
  }

  function tick() {
    if (!row.isConnected || pane.hidden) return cancel()
    position()
    frame = requestAnimationFrame(tick)
  }

  function finish(save: boolean) {
    events.abort()
    cancelAnimationFrame(frame)
    if (!moving) return
    pane.classList.remove('sb-reordering')
    row.classList.remove('sb-moving')
    rows.forEach(node => node.style.removeProperty('transform'))
    if (row.hasPointerCapture(pointer)) row.releasePointerCapture(pointer)
    if (save && index !== from) {
      commit(reordered(names, from, index))
      requestAnimationFrame(() => row.focus({ preventScroll: true }))
    }
  }
  function cancel() { finish(false) }

  window.addEventListener('pointermove', e => {
    if (e.pointerId !== pointer) return
    x = e.clientX
    y = e.clientY
    if (moving || Math.abs(y - startY) < 5 || !row.isConnected) return
    moving = true
    row.setPointerCapture(pointer)
    pane.classList.add('sb-reordering')
    row.classList.add('sb-moving')
    // Escape can precede pointerup. Consume the generated click unless a new press starts.
    const clicks = new AbortController()
    row.addEventListener('click', click => {
      clicks.abort()
      if (click instanceof MouseEvent && click.detail) click.stopPropagation()
    }, { signal: clicks.signal })
    window.addEventListener('pointerdown', () => clicks.abort(), { signal: clicks.signal })
    tick()
  }, { signal })
  window.addEventListener('pointerup', e => {
    if (e.pointerId !== pointer) return
    if (moving) {
      x = e.clientX
      y = e.clientY
      position()
    }
    finish(true)
  }, { signal })
  window.addEventListener('pointercancel', cancel, { signal })
  window.addEventListener('blur', cancel, { signal })
  window.addEventListener('resize', cancel, { signal })
  window.addEventListener('keydown', e => { if (e.key === 'Escape') cancel() }, { signal })
}

function coverImage(cover: Appearance) {
  return <i className={cover.placement === 'row' ? 'sb-wallpaper' : 'sb-dot sb-cover'} aria-hidden="true">
    <b style={imageStyle(cover)} />
  </i>
}

export function Sidebar({ hidden, items, filter, en, collections, onFilter, onSettings, onCreate, onManage,
  covers, itemCovers, onCover, typeCovers, onTypeCover, onReorder }: Props) {
  const sidebar = useRef<HTMLElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const typesButton = useRef<HTMLButtonElement>(null)
  const typeLayout = useRef<TypeLayout | null>(null)
  const typeAnimations = useRef(new Map<HTMLElement, Animation>())
  const typeGhosts = useRef(new Map<TypeKey, HTMLButtonElement>())
  const menu = useRef<HTMLDivElement>(null)
  const manageDialog = useRef<HTMLDialogElement>(null)
  const renameInput = useRef<HTMLInputElement>(null)
  const cancelManage = useRef<HTMLButtonElement>(null)
  const focusAfterManage = useRef<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const flyingName = useRef<HTMLSpanElement>(null)
  const created = useRef<{ name: string; source: DOMRect } | null>(null)
  const [draft, setDraft] = useState('')
  const [context, setContext] = useState<SidebarMenu | null>(null)
  const [preview, setPreview] = useState<HTMLButtonElement | null>(null)
  const [visibleTypes, setVisibleTypes] = useState(readTypes)
  const [typesFailed, setTypesFailed] = useState(false)
  const [action, setAction] = useState<CollectionAction | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(false)
  const name = draft.trim()
  const duplicate = collections.some(existing => existing.toLowerCase() === name.toLowerCase())
  const rename = renameDraft.trim()
  const renameDuplicate = collections.some(existing => existing !== action?.folder && existing.toLowerCase() === rename.toLowerCase())
  const canRename = Boolean(rename && rename !== action?.folder && !renameDuplicate)
  const createTitle = en ? 'New collection' : 'Новая коллекция'
  const renameTitle = en ? 'Rename collection' : 'Переименовать коллекцию'
  const deleteTitle = en ? 'Delete collection' : 'Удалить коллекцию'
  const duplicateText = en ? 'Collection already exists' : 'Такая коллекция уже есть'
  const settings = en ? 'Settings' : 'Настройки'
  const typesTitle = en ? 'Customize types' : 'Настроить типы'

  useLayoutEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    function finishTypeAnimations() {
      typeAnimations.current.forEach(animation => animation.cancel())
      typeAnimations.current.clear()
      typeGhosts.current.forEach(ghost => ghost.remove())
      typeGhosts.current.clear()
    }
    motion.addEventListener('change', finishTypeAnimations)
    return () => {
      motion.removeEventListener('change', finishTypeAnimations)
      finishTypeAnimations()
    }
  }, [])

  useLayoutEffect(() => {
    const pane = sidebar.current
    const layout = typeLayout.current
    typeLayout.current = null
    if (!pane || !layout || hidden) return
    const { rows, key, entering, opacity, top, ghost } = layout
    const duration = 210
    function animate(row: HTMLElement, frames: Keyframe[], onFinish?: () => void) {
      const animation = row.animate(frames, { duration, easing: 'cubic-bezier(.25, .75, .25, 1)' })
      typeAnimations.current.set(row, animation)
      animation.onfinish = () => {
        typeAnimations.current.delete(row)
        onFinish?.()
      }
    }

    for (const [row, previous] of rows) {
      typeAnimations.current.get(row)?.cancel()
      typeAnimations.current.delete(row)
      if (!row.isConnected) continue
      const delta = previous.top - row.getBoundingClientRect().top
      if (delta || previous.opacity !== 1) animate(row, [
        { translate: `0 ${delta}px`, opacity: previous.opacity }, { translate: 'none', opacity: 1 },
      ])
    }
    if (ghost) {
      // Keep the departing row in the sidebar's clipping area without affecting its layout.
      pane.prepend(ghost)
      typeGhosts.current.set(key, ghost)
      animate(ghost, [{ opacity, translate: 'none' }, { opacity: 0, translate: '0 -8px' }], () => {
        ghost.remove()
        typeGhosts.current.delete(key)
      })
    } else if (entering) {
      const row = pane.querySelector<HTMLElement>(`[data-type="${key}"]`)
      if (!row) return
      const delta = top === undefined ? 8 : top - row.getBoundingClientRect().top
      animate(row, [{ opacity: opacity ?? 0, translate: `0 ${delta}px` }, { opacity: 1, translate: 'none' }])
    }
  }, [visibleTypes, hidden])

  useLayoutEffect(() => {
    const node = menu.current
    if (!node) return
    if (hidden || !context || !context.trigger.isConnected) {
      node.hidePopover()
      return
    }
    node.showPopover()
    node.style.left = `${Math.max(8, Math.min(context.x, innerWidth - node.offsetWidth - 8))}px`
    node.style.top = `${Math.max(8, Math.min(context.y, innerHeight - node.offsetHeight - 8))}px`
    node.querySelector('button')?.focus({ preventScroll: true })
    const events = new AbortController()
    const close = () => node.hidePopover()
    window.addEventListener('scroll', event => {
      if (event.target !== node) close()
    }, { capture: true, signal: events.signal })
    window.addEventListener('resize', close, { signal: events.signal })
    return () => events.abort()
  }, [collections, context, hidden])

  useLayoutEffect(() => {
    if (hidden) {
      setPreview(null)
      manageDialog.current?.close()
      return
    }
    if (!action || !manageDialog.current) return
    manageDialog.current.showModal()
    if (action.kind === 'rename') renameInput.current?.select()
    else cancelManage.current?.focus()
  }, [action, hidden])

  useLayoutEffect(() => {
    if (hidden) {
      created.current = null
      dialog.current?.close()
      return
    }
    const pending = created.current
    const overlay = flyingName.current
    if (!pending || !overlay || !sidebar.current) return
    const row = Array.from(sidebar.current.querySelectorAll<HTMLButtonElement>('[data-drop-folder]'))
      .find(button => button.dataset.dropFolder === pending.name)
    if (!row) return
    created.current = null
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    if (!motion.matches) {
      row.classList.add('sb-row-awaiting')
      row.inert = true
    }
    row.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })

    if (motion.matches) {
      row.focus({ preventScroll: true })
      return
    }
    const label = row.querySelector('span')
    const showsName = Boolean(label?.getClientRects().length)
    const target = showsName && label ? label : row.querySelector('.sb-dot') ?? row
    const { source } = pending
    const end = target.getBoundingClientRect()
    const startY = source.top + (source.height - 20) / 2
    const endY = end.top + (end.height - 20) / 2
    const initialFocus = document.activeElement
    overlay.textContent = pending.name
    overlay.hidden = false
    const animation = overlay.animate([
      { transform: `translate(${source.left}px, ${startY}px)`, width: `${source.width}px`, opacity: 1 },
      { transform: `translate(${end.left}px, ${endY}px)`, width: `${end.width}px`, opacity: showsName ? .82 : 0 },
    ], { duration: 390, easing: 'cubic-bezier(.35, 0, .2, 1)', fill: 'both' })

    function stopIfTargetMoves() {
      const current = target.getBoundingClientRect()
      if (current.left !== end.left || current.top !== end.top) animation.cancel()
    }

    const events = new AbortController()
    const { signal } = events
    const finish = () => {
      events.abort()
      animation.oncancel = null
      animation.onfinish = null
      animation.cancel()
      row.inert = false
      row.classList.remove('sb-row-awaiting')
      overlay.hidden = true
    }
    animation.onfinish = () => {
      finish()
      row.animate([{ opacity: .82 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' })
      if (document.activeElement === initialFocus) row.focus({ preventScroll: true })
    }
    animation.oncancel = finish
    window.addEventListener('scroll', stopIfTargetMoves, { capture: true, signal })
    window.addEventListener('resize', () => animation.cancel(), { signal })
    motion.addEventListener('change', () => animation.cancel(), { signal })
    return finish
  }, [collections, hidden])

  const counts = new Map<string, number>()
  const count = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
  for (const item of items) {
    if (item.trashed) {
      count('trash')
      continue
    }
    count('all')
    if (item.favorite) count('favorite')
    if (item.collection) {
      count('collection:' + item.collection)
      continue
    }
    count(item.kind)
    const type = shortcut(item)
    if (type) count(type)
  }

  function row(key: keyof typeof filters) {
    const [Icon, ru, english] = filters[key]
    const label = en ? english : ru
    const total = counts.get(key) ?? 0
    const target: Target | undefined = key === 'all' || key === 'favorite' || key === 'trash'
      ? undefined : { kind: 'type', key }
    const cover = target && typeCovers.get(target.key)
    return (
      <button key={key} title={label} aria-label={label} aria-pressed={filter === key}
        {...(target && menuProps(target))}
        data-type={target?.key}
        onPointerDown={target ? event => beginReorder(event, visibleTypes, saveTypes) : undefined}
        data-drop-trash={key === 'trash' ? 'true' : undefined}
        onClick={() => onFilter(key)}>
        {cover?.image && coverImage(cover)}
        {(!cover?.image || cover.placement === 'row') && <Icon className={key === 'favorite' ? 'sb-heart' : undefined} />}
        <span>{label}</span>
        {(key !== 'trash' || total > 0) && <small>{total}</small>}
      </button>
    )
  }

  function createCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name || duplicate || !input.current) return
    const bounds = input.current.getBoundingClientRect()
    const style = getComputedStyle(input.current)
    const leftInset = parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)
    const rightInset = parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth)
    created.current = {
      name,
      source: new DOMRect(bounds.left + leftInset, bounds.top, bounds.width - leftInset - rightInset, bounds.height),
    }
    onCreate(name)
    dialog.current?.close()
  }

  function menuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault()
      event.stopPropagation()
      event.currentTarget.hidePopover()
      context?.trigger.focus({ preventScroll: true })
      return
    }
    const entries = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
    const index = entries.indexOf(document.activeElement as HTMLButtonElement)
    const destinations: Record<string, number> = {
      ArrowDown: (index + 1) % entries.length,
      ArrowUp: (index - 1 + entries.length) % entries.length,
      Home: 0,
      End: entries.length - 1,
    }
    const next = destinations[event.key]
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    entries[next]?.focus()
  }

  function openMenu(target: Target, trigger: HTMLButtonElement, point?: { x: number; y: number }) {
    setPreview(null)
    const bounds = trigger.getBoundingClientRect()
    setTypesFailed(false)
    setContext({ ...target, trigger, x: point?.x ?? bounds.left, y: point?.y ?? bounds.bottom })
  }

  function menuProps(target: Exclude<Target, { kind: 'types' }>) {
    const folder = target.kind === 'folder'
    return {
      'aria-haspopup': 'menu' as const,
      'aria-expanded': folder ? context?.kind === 'folder' && context.folder === target.folder
        : context?.kind === 'type' && context.key === target.key,
      'aria-keyshortcuts': folder ? 'Shift+F10 Alt+ArrowUp Alt+ArrowDown' : 'Shift+F10',
      onContextMenu(event: ReactMouseEvent<HTMLButtonElement>) {
        event.preventDefault()
        const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined
        openMenu(target, event.currentTarget, point)
      },
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (folder && event.altKey && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
          event.preventDefault()
          moveFolder(target.folder, event.currentTarget, event.key === 'ArrowUp' ? -1 : 1)
        } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          event.stopPropagation()
          openMenu(target, event.currentTarget)
        }
      },
    }
  }

  function moveFolder(folder: string, trigger: HTMLButtonElement, direction: number) {
    const from = collections.indexOf(folder)
    const to = from + direction
    if (from === -1 || to < 0 || to >= collections.length) return
    menu.current?.hidePopover()
    onReorder(reordered(collections, from, to))
    requestAnimationFrame(() => trigger.focus())
  }

  function toggleType(key: TypeKey) {
    const hide = visibleTypes.includes(key)
    const next = hide ? visibleTypes.filter(type => type !== key) : [...visibleTypes,key]
    if (!saveTypes(next)) return
    const pane = sidebar.current
    if (pane && !pane.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const rows = new Map(Array.from(pane.querySelectorAll<HTMLElement>(':scope > :is(button, h3):not(.sb-type-ghost)'))
        .map(row => [row, { top: row.getBoundingClientRect().top, opacity: Number(getComputedStyle(row).opacity) }]))
      const row = hide ? pane.querySelector<HTMLButtonElement>(`[data-type="${key}"]`) : typeGhosts.current.get(key)
      const rect = row?.getBoundingClientRect()
      const opacity = row ? Number(getComputedStyle(row).opacity) : undefined
      typeLayout.current = { rows, key, entering: !hide, opacity, top: rect?.top }
      if (row && rect && hide) {
        const ghost = row.cloneNode(true) as HTMLButtonElement
        const bounds = pane.getBoundingClientRect()
        ghost.classList.remove('sb-moving')
        ghost.classList.add('sb-type-ghost')
        ghost.removeAttribute('data-type')
        ghost.inert = true
        ghost.setAttribute('aria-hidden', 'true')
        ghost.style.cssText = `left:${rect.left - bounds.left - pane.clientLeft}px;top:${rect.top - bounds.top - pane.clientTop + pane.scrollTop}px;width:${rect.width}px;height:${rect.height}px`
        typeLayout.current.ghost = ghost
      } else if (row) {
        typeAnimations.current.get(row)?.cancel()
        typeAnimations.current.delete(row)
        row.remove()
        typeGhosts.current.delete(key)
      }
    }
    if (hide && filter === key) onFilter('all')
    if (context?.kind === 'type') {
      menu.current?.hidePopover()
      typesButton.current?.focus({ preventScroll: true })
    }
  }

  function saveTypes(names: string[]) {
    const next = names.filter((key): key is TypeKey => types.some(type => type === key))
    try {
      localStorage.setItem('stash.types', JSON.stringify(next))
    } catch {
      setTypesFailed(true)
      return
    }
    setTypesFailed(false)
    setVisibleTypes(next)
    return true
  }

  function startManage(kind: CollectionAction['kind']) {
    if (context?.kind !== 'folder') return
    menu.current?.hidePopover()
    context.trigger.focus({ preventScroll: true })
    setContext(null)
    setFailed(false)
    setRenameDraft(context.folder)
    focusAfterManage.current = context.folder
    setAction({ folder: context.folder, kind })
  }

  function editCover() {
    if (!context) return
    menu.current?.hidePopover()
    context.trigger.focus({ preventScroll: true })
    setContext(null)
    if (context.kind === 'folder') onCover(context.folder)
    if (context.kind === 'type') onTypeCover(context.key)
  }

  async function submitManage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || working || (action.kind === 'rename' && !canRename)) return
    const next = action.kind === 'rename' ? rename : null
    setWorking(true)
    setFailed(false)
    try {
      if (await onManage(action.folder, next)) {
        focusAfterManage.current = next
        manageDialog.current?.close()
      } else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setWorking(false)
    }
  }

  function closeManage() {
    setAction(null)
    const folder = focusAfterManage.current
    focusAfterManage.current = null
    if (hidden) return
    const row = Array.from(sidebar.current?.querySelectorAll<HTMLButtonElement>('[data-drop-folder]') ?? [])
      .find(button => button.dataset.dropFolder === folder)
    const target = row ?? createButton.current
    target?.focus()
  }

  return <>
    <aside id="stash-sidebar" ref={sidebar} className="stash-sidebar" hidden={hidden} inert={hidden}
      aria-label={en ? 'Library' : 'Библиотека'}>

      {row('all')}
      {row('favorite')}
      <h3>
        <span>{en ? 'Type' : 'Тип материала'}</span>
        <button ref={typesButton} title={typesTitle} aria-label={typesTitle} aria-haspopup="menu"
          aria-expanded={context?.kind === 'types'}
          onClick={event => openMenu({ kind: 'types' }, event.currentTarget)}>
          <Plus />
        </button>
      </h3>
      {visibleTypes.map(row)}
      <h3>
        <span>{en ? 'Collections' : 'Коллекции'}</span>
        <button ref={createButton} aria-label={createTitle} title={createTitle} onClick={() => dialog.current?.showModal()}>
          <Plus />
        </button>
      </h3>
      {collections.map(folder => {
        const key = 'collection:' + folder
        const cover = covers.get(folder)
        return (
          <button key={key} className="sb-folder" data-drop-folder={folder}
            title={folder} aria-label={folder} aria-pressed={filter === key}
            {...menuProps({ kind: 'folder', folder })}
            onPointerEnter={event => {
              if (!event.buttons && event.pointerType !== 'touch' && !context) setPreview(event.currentTarget)
            }}
            onPointerLeave={() => setPreview(null)}
            onFocus={event => {
              if (!context && event.currentTarget.matches(':focus-visible')) setPreview(event.currentTarget)
            }}
            onBlur={() => setPreview(null)}
            onClick={() => { setPreview(null); onFilter(key) }}
            onPointerDown={event => beginReorder(event, collections, onReorder)}>
            {cover?.image && coverImage(cover)}
            {(!cover?.image || cover.placement === 'row') &&
              <i className="sb-dot" aria-hidden="true">{Array.from(folder)[0]}</i>}
            <FolderOpen />
            <span>{folder}</span>
            <small>{counts.get(key) ?? 0}</small>
          </button>
        )
      })}
      <div className="sb-space" />
      {row('trash')}
      <button aria-label={settings} title={settings} onClick={onSettings}>
        <SlidersHorizontal /><span>{settings}</span>
      </button>
    </aside>
    {!hidden && !context && !action && <CollectionPreview row={preview} items={items} covers={itemCovers}
      dismiss={setPreview} />}
    <div className="sb-collection-menu" ref={menu} popover="auto" role="menu"
      aria-label={context?.kind === 'folder' ? (en ? 'Collection actions' : 'Действия с коллекцией') : typesTitle}
      onKeyDown={menuKey}
      onToggle={event => { if (!event.currentTarget.matches(':popover-open')) setContext(null) }}>
      {context?.kind === 'types' ? types.map(key => {
        const [Icon, ru, english] = filters[key]
        const checked = visibleTypes.includes(key)
        return <button key={key} type="button" role="menuitemcheckbox" aria-checked={checked}
          tabIndex={-1} onClick={() => toggleType(key)}>
          <Icon aria-hidden="true" />{en ? english : ru}
          {checked && <Check className="sb-check" aria-hidden="true" />}
        </button>
      }) : <button type="button" role="menuitem" tabIndex={-1} onClick={editCover}>
          <ImagePlus aria-hidden="true" />{en ? 'Change cover' : 'Изменить обложку'}
        </button>}
      {context?.kind === 'type' && <button type="button" role="menuitem" tabIndex={-1} onClick={() => toggleType(context.key)}>
        <EyeOff aria-hidden="true" />{en ? 'Hide' : 'Скрыть'}
      </button>}
      {context?.kind === 'folder' && <>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => startManage('rename')}>
          <Pencil aria-hidden="true" />{en ? 'Rename' : 'Переименовать'}
        </button>
        {collections.length > 1 && <>
          <button type="button" role="menuitem" tabIndex={-1} disabled={collections[0] === context.folder}
            onClick={() => moveFolder(context.folder, context.trigger, -1)}>
            <ArrowUp aria-hidden="true" />{en ? 'Move up' : 'Переместить выше'}
          </button>
          <button type="button" role="menuitem" tabIndex={-1} disabled={collections.at(-1) === context.folder}
            onClick={() => moveFolder(context.folder, context.trigger, 1)}>
            <ArrowDown aria-hidden="true" />{en ? 'Move down' : 'Переместить ниже'}
          </button>
        </>}
        <button type="button" role="menuitem" className="sb-delete" tabIndex={-1} onClick={() => startManage('delete')}>
          <Trash2 aria-hidden="true" />{en ? 'Delete' : 'Удалить'}
        </button>
      </>}
      {typesFailed && <p role="alert">{en ? 'Could not save. Try again.' : 'Не удалось сохранить. Повторите попытку.'}</p>}
    </div>
    <dialog className="sb-dialog" ref={manageDialog} aria-labelledby="sb-manage"
      aria-describedby={action?.kind === 'delete' ? 'sb-delete-description' : undefined}
      onClose={closeManage} onCancel={event => { if (working) event.preventDefault() }}
      onPaste={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      {action && <form onSubmit={submitManage} aria-busy={working}>
        <h2 id="sb-manage">{action.kind === 'rename' ? renameTitle : deleteTitle}</h2>
        {action.kind === 'rename' ? <>
          <input ref={renameInput} autoFocus value={renameDraft} readOnly={working}
            aria-label={en ? 'Name' : 'Название'} aria-invalid={renameDuplicate}
            onChange={event => { setRenameDraft(event.target.value); setFailed(false) }} />
          {renameDuplicate && <p role="alert">{duplicateText}</p>}
        </> : <p id="sb-delete-description" className="sb-delete-description">
          {en ? <>Delete “{action.folder}”? Its materials will stay in the library.</> :
            <>Удалить «{action.folder}»? Материалы останутся в библиотеке.</>}
        </p>}
        {failed && <p role="alert">{en ? 'Could not update the collection. Try again.' : 'Не удалось изменить коллекцию. Попробуйте ещё раз.'}</p>}
        <div>
          <button ref={cancelManage} type="button" disabled={working} onClick={() => manageDialog.current?.close()}>
            {en ? 'Cancel' : 'Отмена'}
          </button>
          <button type="submit" disabled={working || (action.kind === 'rename' && !canRename)}>
            {action.kind === 'rename' ? (en ? 'Save' : 'Сохранить') : (en ? 'Delete' : 'Удалить')}
          </button>
        </div>
      </form>}
    </dialog>
    <span className="sb-flying-name" ref={flyingName} aria-hidden="true" hidden />
    <dialog className="sb-dialog" ref={dialog} aria-labelledby="sb-new"
      onClose={() => setDraft('')} onPaste={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}>
      <form onSubmit={createCollection}>
        <h2 id="sb-new">{createTitle}</h2>
        <input ref={input} autoFocus aria-label={en ? 'Name' : 'Название'} placeholder={en ? 'Name' : 'Название'}
          value={draft} onChange={event => setDraft(event.target.value)} aria-invalid={duplicate} />
        {duplicate && <p role="alert">{duplicateText}</p>}
        <div>
          <button type="button" onClick={() => dialog.current?.close()}>{en ? 'Cancel' : 'Отмена'}</button>
          <button type="submit" disabled={!name || duplicate}>{en ? 'Create' : 'Создать'}</button>
        </div>
      </form>
    </dialog>
  </>
}

