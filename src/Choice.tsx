import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import './choice.css'

type Props = {
  value: string
  options: [string, string][]
  label: string
  onChange: (value: string) => void
  disabled?: boolean
}

export function Choice({ value, options, label, onChange, disabled }: Props) {
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const id = useId()
  const selected = options.findIndex(([key]) => key === value)
  const index = Math.min(highlighted, options.length - 1)
  const expanded = open && !disabled && options.length > 0

  useLayoutEffect(() => {
    const button = trigger.current
    const list = menu.current
    if (!button || !list) return
    if (!expanded) {
      if (list.matches(':popover-open')) list.hidePopover()
      return
    }

    function position() {
      if (!button || !list) return
      const rect = button.getBoundingClientRect()
      const margin = 8
      const gap = 5
      const { clientWidth, clientHeight } = document.documentElement
      const width = Math.min(Math.max(rect.width, 172), clientWidth - margin * 2)
      const below = clientHeight - rect.bottom - gap - margin
      const above = rect.top - gap - margin
      list.style.width = `${width}px`
      const desired = Math.min(list.scrollHeight + 2, 260)
      const flip = below < desired && above > below
      list.style.left = `${Math.max(margin, Math.min(rect.left, clientWidth - width - margin))}px`
      list.style.maxHeight = `${Math.max(0, Math.min(260, flip ? above : below))}px`
      list.style.top = flip ? 'auto' : `${rect.bottom + gap}px`
      list.style.bottom = flip ? `${clientHeight - rect.top + gap}px` : 'auto'
      list.dataset.side = flip ? 'above' : 'below'
    }

    if (!list.matches(':popover-open')) list.showPopover()
    position()
    function updateOnScroll(event: Event) {
      if (event.target !== list) position()
    }
    window.addEventListener('resize', position)
    window.addEventListener('scroll', updateOnScroll, true)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', updateOnScroll, true)
    }
  }, [expanded, options.length])

  useLayoutEffect(() => {
    if (!expanded || index < 0) return
    const list = menu.current
    const option = list?.children[index] as HTMLElement | undefined
    if (!list || !option) return
    const offset = option.offsetTop
    if (offset < list.scrollTop) list.scrollTop = offset
    else if (offset + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = offset + option.offsetHeight - list.clientHeight
    }
  }, [expanded, index])

  useEffect(() => {
    if (!expanded) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [expanded])

  function show(index: number) {
    setHighlighted(index)
    setOpen(true)
  }

  function choose(index: number) {
    const option = options[index]
    if (option) onChange(option[0])
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        show(expanded ? Math.max(0, Math.min(index + step, options.length - 1)) :
          selected < 0 && step < 0 ? options.length - 1 : Math.max(0, selected))
        break
      }
      case 'Home':
      case 'End':
        event.preventDefault()
        show(event.key === 'Home' ? 0 : options.length - 1)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (expanded) choose(index)
        else show(Math.max(0, selected))
        break
      case 'Escape':
        if (expanded) {
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
        }
        break
      default: {
        if (event.key.length !== 1) return
        const prefix = event.key.toLocaleLowerCase()
        const start = expanded ? index : selected
        const next = [...options.slice(start + 1), ...options.slice(0, start + 1)]
          .findIndex(([, name]) => name.toLocaleLowerCase().startsWith(prefix))
        if (next >= 0) {
          event.preventDefault()
          show((start + 1 + next) % options.length)
        }
      }
    }
  }

  return <div className="stash-choice" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <button type="button" className="choice-trigger" role="combobox" ref={trigger} aria-label={label}
      aria-controls={id} aria-expanded={expanded} aria-haspopup="listbox"
      aria-activedescendant={expanded && index >= 0 ? `${id}-${index}` : undefined}
      disabled={disabled || !options.length} onKeyDown={navigate}
      onClick={() => expanded ? setOpen(false) : show(Math.max(0, selected))}>
      <span>{options[selected]?.[1] ?? label}</span>
      <ChevronDown size={14} aria-hidden="true" />
    </button>
    <div className="choice-list" ref={menu} id={id} popover="manual" role="listbox" aria-label={label}>
      {options.map(([key, text], optionIndex) => (
        <div key={key} className="choice-option" id={`${id}-${optionIndex}`} role="option"
          data-highlighted={expanded && index === optionIndex} aria-selected={key === value}
          onMouseDown={event => { if (event.button === 0) event.preventDefault() }}
          onClick={() => choose(optionIndex)}>
          <span>{text}</span>
          {key === value && <Check size={15} aria-hidden="true" />}
        </div>
      ))}
    </div>
  </div>
}
