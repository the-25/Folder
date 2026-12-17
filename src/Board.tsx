import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Copy, Download, Expand, Folder, FolderMinus, Heart, Image, Pin, PinOff, Trash2, Undo2 } from 'lucide-react'
import type { Appearance } from './appearance'
import { downloadFile } from './downloads'
import { beginDrag } from './drag'
import { mediaType } from './Media'
import { CardContent } from './CardContent'
import type { Item } from './library'
import './board-menu.css'

export type Layout = 'compact' | 'regular' | 'large'
type Props = {
  items: Item[]
  collections: string[]
  layout: Layout
  en: boolean
  open: (item: Item) => void
  change: (item: Item, patch: Partial<Item>) => void
  edit: (item: Item, text: string) => void
  remove: (item: Item) => void
  move: (item: Item, name: string | undefined) => Promise<boolean>
  reorder: (item:Item, index:number) => void
  covers: Map<string, Appearance>
  onCover: (item: Item) => void
}

type MenuContext = { id: string, x: number, y: number, trigger: HTMLElement, revision: number }

function isPinned(item: Item) { return Boolean(item.pinned && !item.trashed) }

export function Board({items, collections, layout, en, open, change, edit, remove, move, reorder, covers, onCover}: Props) {
  const grid = useRef<HTMLDivElement>(null)
  const [context,setContext] = useState<MenuContext>()
  const chosen = items.find(item => item.id === context?.id)
  const insertion = useRef<{id:string,index:number} | null>(null)
  const refresh = useRef<() => void>(() => {})
  const pinnedCount = items.filter(isPinned).length
  const orderKey = JSON.stringify(items.map(item => item.id))
  useLayoutEffect(() => {
    const root = grid.current!
    const cards = Array.from(root.querySelectorAll<HTMLElement>('article.board-card'))
    // Place each card in the shortest column without changing keyboard order.
    function arrange() {
      const gap = layout === 'compact' ? 12 : 20
      const minimum = {compact: 210, regular: 284, large: 410}[layout]
      const count = Math.max(1, Math.floor((root.clientWidth + gap) / (minimum + gap)))
      const width = (root.clientWidth - (count - 1) * gap) / count
      const heights = Array<number>(count).fill(0)
      for (const card of cards) card.style.width = width + 'px'
      const order = cards.slice()
      if (insertion.current) {
        const {id,index} = insertion.current
        const source = order.findIndex(node => node.dataset.id === id)
        if (source >= 0) order.splice(index,0,order.splice(source,1)[0])
      }
      for (const [index, card] of order.entries()) {
        if (index > 0 && index === pinnedCount) heights.fill(Math.max(...heights) + 8)
        const column = heights.indexOf(Math.min(...heights))
        if (!card.classList.contains('lifted')) {
          card.style.left = column * (width + gap) + 'px'
          card.style.top = heights[column] + 'px'
        }
        heights[column] += card.offsetHeight + gap
      }
      root.style.height = Math.max(...heights) + 'px'
    }
    refresh.current = arrange
    arrange()
    const observer = new ResizeObserver(arrange)
    observer.observe(root)
    cards.forEach(card => observer.observe(card))
    return () => observer.disconnect()
  }, [orderKey, layout, pinnedCount])

  function openMenu(item: Item, trigger: HTMLElement, point?: { x: number, y: number }) {
    const bounds = trigger.getBoundingClientRect()
    setContext(previous => ({id:item.id, trigger, x:point?.x ?? bounds.left, y:point?.y ?? bounds.bottom,
      revision:(previous?.revision ?? 0) + 1}))
  }

  return <div ref={grid} className={'board ' + layout}>
    {items.map((item, sourceIndex) => <article key={item.id} data-id={item.id} data-pinned={isPinned(item) || undefined}
      className="board-card" tabIndex={0} aria-label={item.title} aria-keyshortcuts="Shift+F10"
      aria-description={isPinned(item) ? (en ? 'Pinned' : 'Закреплено') : undefined}
      onContextMenu={event => {
        event.preventDefault()
        const point = event.clientX || event.clientY ? {x:event.clientX,y:event.clientY} : undefined
        openMenu(item,event.currentTarget,point)
      }}
      style={{viewTransitionName: 'card-' + item.id}}
      onDragStart={event => event.preventDefault()}
      onPointerDown={event => {
        if (item.trashed) return
        const card = event.currentTarget
        const slotInGroup = (index: number) => isPinned(item) ? Math.min(index, pinnedCount - 1) : Math.max(index, pinnedCount)
        beginDrag(event,index => {
          insertion.current = index === undefined ? null : {id:item.id,index:slotInGroup(index)}
          refresh.current()
        },(target,index) => {
          insertion.current = null
          if (target?.dataset.dropTrash) remove(item)
          else if (target?.dataset.dropFolder) {
            // The drag already landed in the folder. Avoid flashing the original tile
            // while IndexedDB commits and the board captures its pre-layout snapshot.
            card.style.visibility = 'hidden'
            void move(item,target.dataset.dropFolder).finally(() => card.style.removeProperty('visibility'))
          }
          else if (slotInGroup(index) !== sourceIndex) reorder(item,slotInGroup(index))
        })
      }}
      onClick={event => {
        if (!(event.target as Element).closest('button, input, label, a, audio, video')) open(item)
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          event.stopPropagation()
          openMenu(item,event.currentTarget)
        }
        if (event.key === 'Enter') open(item)
        if (event.key === 'Delete') remove(item)
      }}>
      <CardContent item={item} en={en} cover={covers.get(item.id)}
        onText={text => { if (!item.trashed) edit(item,text) }}/>
      <div className="card-actions">
        {isPinned(item) && <span className="card-pin" aria-hidden="true"><Pin/></span>}
        {item.trashed ?
          <button title={en ? 'Restore' : 'Восстановить'} onClick={() => change(item,{trashed:false})}><Undo2/></button> :
          <button className="like" aria-pressed={item.favorite} title={item.favorite ? (en ? 'Unlike' : 'Убрать лайк') : (en ? 'Like' : 'Нравится')}
            onClick={() => change(item,{favorite:!item.favorite})}>
            <Heart fill={item.favorite ? 'currentColor' : 'none'}/>
          </button>}
        <button title={item.trashed ? (en ? 'Delete permanently' : 'Удалить навсегда') : (en ? 'Move to trash' : 'В корзину')}
          onClick={() => remove(item)}><Trash2/></button>
      </div>
    </article>)}
    {chosen && context && <CardMenu key={context.revision} item={chosen} context={context}
      collections={collections} en={en} open={open} change={change} remove={remove} move={move}
      cover={covers.get(chosen.id)} onCover={onCover}
      dismiss={() => setContext(current => current === context ? undefined : current)}/>}
  </div>
}

type CardMenuProps = Pick<Props, 'en' | 'collections' | 'open' | 'change' | 'remove' | 'move' | 'onCover'> & {
  item: Item
  context: MenuContext
  cover?: Appearance
  dismiss: () => void
}

function CardMenu({item, context, cover, dismiss, en, collections, open, change, remove, move, onCover}: CardMenuProps) {
  const menu = useRef<HTMLDivElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  const collectionTrigger = useRef<HTMLButtonElement>(null)
  const collectionList = useRef<HTMLDivElement>(null)
  const collectionCloseTimer = useRef<number>(undefined)
  const collectionListId = useId()
  const [choosingCollection, setChoosingCollection] = useState(false)
  const [pending, setPending] = useState(false)
  const [moveFailed, setMoveFailed] = useState(false)
  const [feedback, setFeedback] = useState<{text: string, error?: boolean}>()
  const t = (ru: string, english: string) => en ? english : ru
  const file = item.kind === 'file' || item.kind === 'image' ? item.file : undefined
  const canEditCover = !item.trashed && (item.kind === 'link' || item.kind === 'file' || item.kind === 'image')
  const destinations = collections.filter(name => name !== item.collection)
  const canMove = !item.trashed && Boolean(destinations.length || item.collection)

  useLayoutEffect(() => {
    const node = menu.current!
    node.showPopover()
    const hide = () => node.hidePopover()
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && node.contains(event.target)) return
      hide()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', hide)
    return () => {
      window.clearTimeout(collectionCloseTimer.current)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', hide)
    }
  }, [])

  useLayoutEffect(() => {
    const node = menu.current!
    const scroller = actions.current!
    const list = collectionList.current
    const trigger = collectionTrigger.current
    const margin = 8
    function position() {
      let x = Math.max(margin, Math.min(context.x, innerWidth - node.offsetWidth - margin))
      const y = Math.max(margin, Math.min(context.y, innerHeight - node.offsetHeight - margin))
      if (list && trigger) {
        const availableRight = innerWidth - margin - x - node.offsetWidth
        const availableLeft = x - margin
        const toLeft = availableRight < list.offsetWidth && availableLeft > availableRight
        // Leave room beside the primary menu before hover so its trigger stays put.
        x = toLeft ? Math.max(x, list.offsetWidth + margin) : Math.min(x, innerWidth - node.offsetWidth - list.offsetWidth - margin)
        const anchorY = y + node.clientTop + scroller.offsetTop + trigger.offsetTop - scroller.scrollTop
        const listY = Math.max(margin, Math.min(anchorY, innerHeight - list.offsetHeight - margin))
        list.style.left = (toLeft ? -list.offsetWidth - node.clientLeft : node.offsetWidth - node.clientLeft) + 'px'
        list.style.top = (listY - y - node.clientTop) + 'px'
        node.dataset.submenuSide = toLeft ? 'left' : 'right'
      }
      node.style.left = x + 'px'
      node.style.top = y + 'px'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(node)
    if (list) observer.observe(list)
    scroller.addEventListener('scroll', position)
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', position)
    }
  }, [context, canMove])

  useLayoutEffect(() => {
    actions.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true})
  }, [])

  function closeMenu() {
    menu.current?.hidePopover()
    context.trigger.focus({preventScroll:true})
    dismiss()
  }

  function cancelCollectionClose() {
    window.clearTimeout(collectionCloseTimer.current)
  }

  function openCollections(focus = false) {
    cancelCollectionClose()
    setChoosingCollection(true)
    if (focus) requestAnimationFrame(() => collectionList.current?.querySelector('button')?.focus())
  }

  function closeCollections(returnFocus = false) {
    cancelCollectionClose()
    if (returnFocus || collectionList.current?.contains(document.activeElement)) collectionTrigger.current?.focus()
    setChoosingCollection(false)
  }

  async function copyName(name: string) {
    try {
      await navigator.clipboard.writeText(name)
      setFeedback({text: t('Имя скопировано.', 'Name copied.')})
    } catch {
      setFeedback({text: t('Не удалось скопировать имя.', 'Could not copy the name.'), error: true})
    }
  }

  async function moveTo(name: string | undefined) {
    if (pending) return
    const sibling = [context.trigger.nextElementSibling, context.trigger.previousElementSibling]
      .find((node): node is HTMLElement => node instanceof HTMLElement && node.matches('.board-card'))
    setPending(true)
    setMoveFailed(false)
    try {
      if (await move(item, name)) {
        closeMenu()
        requestAnimationFrame(() => {
          if (context.trigger.isConnected || document.activeElement !== document.body) return
          const fallback = sibling?.isConnected ? sibling :
            document.querySelector<HTMLElement>('main .empty button, main input[type=search]')
          fallback?.focus({preventScroll:true})
        })
      } else setMoveFailed(true)
    } catch {
      setMoveFailed(true)
    } finally {
      setPending(false)
    }
  }

  return <div className="card-menu board-menu" ref={menu} popover="auto"
      role="group" aria-label={t('Действия с материалом', 'Material actions')}
      onToggle={event => { if (!event.currentTarget.matches(':popover-open')) dismiss() }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          if (choosingCollection && !pending) closeCollections(true)
          else closeMenu()
        }
      }}>
      <div ref={actions} className="board-menu-actions"
        onPointerOver={event => {
          const button = (event.target as Element).closest('button')
          if (choosingCollection && !pending && button && button !== collectionTrigger.current) {
            cancelCollectionClose()
            collectionCloseTimer.current = window.setTimeout(closeCollections, 200)
          }
        }}
        onFocusCapture={event => {
          if (choosingCollection && !pending && !collectionTrigger.current?.contains(event.target)) closeCollections()
        }}>
        {canEditCover && <button onClick={() => { closeMenu(); onCover(item) }}>
          <Image aria-hidden="true"/>{t('Изменить обложку', 'Change cover')}
        </button>}
        {item.kind === 'file' && file && !item.trashed && !mediaType(file) && !cover?.image &&
          <div className="tones" role="group" aria-label={t('Цвет обложки', 'Cover color')}>
            {['','#2772cb','#25946c','#e17b25','#dc465e','#8862ce'].map(tone =>
              <button key={tone} title={tone || t('Автоматически', 'Automatic')}
                aria-pressed={(item.tone ?? '') === tone} style={{backgroundColor:tone}}
                onClick={() => change(item,{tone:tone || undefined})}>{tone ? '' : 'A'}</button>)}
          </div>}
        <button onClick={() => { closeMenu(); open(item) }}><Expand aria-hidden="true"/>{t('Открыть', 'Open')}</button>
        {file && <>
          <button onClick={() => { closeMenu(); void downloadFile(file,en) }}>
            <Download aria-hidden="true"/>{t('Скачать оригинал', 'Download original')}
          </button>
          <button onClick={() => void copyName(file.name)}><Copy aria-hidden="true"/>{t('Копировать имя', 'Copy name')}</button>
        </>}
        {canMove && <button ref={collectionTrigger} data-collection-trigger="" aria-controls={collectionListId}
          aria-expanded={choosingCollection} onClick={() => openCollections(true)}
          onPointerEnter={event => { if (event.pointerType !== 'touch') openCollections() }}
          onKeyDown={event => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
              event.preventDefault()
              openCollections(true)
            }
          }}>
          <Folder aria-hidden="true"/>{t('Переместить в коллекцию', 'Move to collection')}
          <ChevronRight className="board-menu-chevron" aria-hidden="true"/>
        </button>}
        {!item.trashed && <button onClick={() => { closeMenu(); change(item,{pinned:!item.pinned}) }}>
          {item.pinned ? <PinOff aria-hidden="true"/> : <Pin aria-hidden="true"/>}
          {item.pinned ? t('Открепить', 'Unpin') : t('Закрепить', 'Pin')}
        </button>}
        {item.trashed ?
          <button onClick={() => { closeMenu(); change(item,{trashed:false}) }}><Undo2 aria-hidden="true"/>{t('Восстановить', 'Restore')}</button> :
          <button onClick={() => { closeMenu(); change(item,{favorite:!item.favorite}) }}><Heart aria-hidden="true"/>
            {item.favorite ? t('Убрать лайк', 'Unlike') : t('Нравится', 'Like')}
          </button>}
        <button className="board-menu-trash" onClick={() => { closeMenu(); remove(item) }}><Trash2 aria-hidden="true"/>
          {item.trashed ? t('Удалить навсегда', 'Delete permanently') : t('В корзину', 'Move to trash')}
        </button>
        {feedback && <p className="board-menu-feedback" role={feedback.error ? 'alert' : 'status'}>
          {!feedback.error && <Check aria-hidden="true"/>}{feedback.text}
        </p>}
      </div>
      {canMove && <div ref={collectionList} id={collectionListId} className="board-menu-collections" inert={!choosingCollection}
        role="group" aria-label={t('Коллекции', 'Collections')} aria-busy={pending}
        onPointerEnter={cancelCollectionClose}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft' && !pending) {
            event.preventDefault()
            closeCollections(true)
          }
          if (!['ArrowDown', 'ArrowUp', 'Tab'].includes(event.key)) return
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = buttons.indexOf(event.target as HTMLButtonElement)
          if (index < 0) return
          if (event.key === 'Tab') {
            if ((event.shiftKey && index === 0) || (!event.shiftKey && index === buttons.length - 1)) {
              event.preventDefault()
              const trigger = collectionTrigger.current
              if (event.shiftKey) trigger?.focus()
              else (trigger?.nextElementSibling as HTMLButtonElement | null)?.focus()
              if (!pending) closeCollections()
            }
            return
          }
          event.preventDefault()
          const offset = event.key === 'ArrowDown' ? 1 : -1
          buttons[(index + offset + buttons.length) % buttons.length]?.focus()
        }}>
        {destinations.map(name => <button key={name} aria-disabled={pending} onClick={() => void moveTo(name)}>
          <Folder aria-hidden="true"/>{name}
        </button>)}
        {item.collection && <button aria-disabled={pending} onClick={() => void moveTo(undefined)}>
          <FolderMinus aria-hidden="true"/>{t('Убрать из коллекции', 'Remove from collection')}
        </button>}
        {moveFailed && <p className="board-menu-feedback" role="alert">
          {t('Не удалось изменить коллекцию.', 'Could not change the collection.')}
        </p>}
      </div>}
    </div>
}

