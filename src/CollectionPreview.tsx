import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CodeXml, FileText, Globe, NotebookPen } from 'lucide-react'
import { imageStyle, type Appearance } from './appearance'
import type { Item } from './library'
import './CollectionPreview.css'

type Props = {
  row: HTMLButtonElement | null
  dismiss: (row: null) => void
  items: Item[]
  covers: Map<string, Appearance>
}

// Draw only the first frame, including for animated images.
function Snapshot({ file }: { file: File }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let active = true
    createImageBitmap(file).then(image => {
      const canvas = ref.current
      if (active && canvas) {
        const side = Math.min(image.width, image.height)
        canvas.getContext('2d')?.drawImage(image, (image.width-side)/2, (image.height-side)/2,
          side, side, 0, 0, canvas.width, canvas.height)
        canvas.style.background = 'var(--surface)'
      }
      image.close()
    }).catch(() => {}) // The file name remains visible if decoding fails.
    return () => { active = false }
  }, [file])
  return <canvas ref={ref} width={200} height={200} />
}

function Miniature({ item, cover }: { item: Item; cover?: Appearance }) {
  if (cover?.image) return <div style={imageStyle(cover)} />
  if (item.kind === 'color') return <div style={{ backgroundColor: item.text.trim() }} />
  const Icon = item.kind === 'link' ? Globe : item.kind === 'note' ? NotebookPen : item.kind === 'code' ? CodeXml : FileText
  return <>
    <div className={'sb-mini-' + item.kind} style={{ backgroundColor: item.tone }}>
      <Icon size={18} />
      <span>{(item.kind === 'link' ? item.detail : item.text || item.title).slice(0, 100)}</span>
    </div>
    {item.kind === 'image' && item.file && <Snapshot file={item.file} />}
  </>
}

export function CollectionPreview({ row, dismiss, items, covers }: Props) {
  const [anchor, setAnchor] = useState<{ row: HTMLButtonElement; rect: DOMRect; folder: string } | null>(null)
  useLayoutEffect(() => {
    if (!row) {
      const timer = window.setTimeout(() => setAnchor(null), 190)
      return () => clearTimeout(timer)
    }
    const events = new AbortController()
    const close = () => dismiss(null)
    const options = { capture: true, signal: events.signal }
    for (const name of ['pointerdown','dragstart','dragenter','resize','blur','contextmenu']) {
      window.addEventListener(name, close, options)
    }
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape') close()
    }, options)
    const timer = window.setTimeout(() => {
      if (!row.isConnected || row.closest('[hidden], .sb-reordering') ||
        document.querySelector('dialog[open], :popover-open:not(.save-status), body.holding')) return close()
      setAnchor({ row, rect: row.getBoundingClientRect(), folder: row.dataset.dropFolder! })
      window.addEventListener('scroll', close, options)
    }, 155)
    return () => {
      events.abort()
      clearTimeout(timer)
    }
  }, [row, dismiss])

  if (!anchor) return null
  const sample: Item[] = []
  const { folder, rect } = anchor
  for (const item of items) {
    if (item.collection === folder && !item.trashed) sample.push(item)
    if (sample.length === 3) break
  }
  if (!sample.length) return null
  const width = 88 + 48 * (sample.length - 1)
  const left = Math.min(rect.right + 14, innerWidth - width - 20)
  const top = Math.max(58, Math.min(rect.top + rect.height / 2, innerHeight - 68))
  return <div className="sb-fan" key={folder} aria-hidden="true"
    data-open={anchor.row === row} style={{ left, top }}>
    {sample.map((item, index) => {
      const offset = index - (sample.length - 1) / 2
      return <div key={item.id} className="sb-mini" style={{
        transform: 'translate(' + index * 48 + 'px,' + Math.abs(offset) * 7 + 'px) rotate(' + offset * 12 + 'deg)',
        transitionDelay: anchor.row === row ? index * 30 + 'ms' : '0ms',
      }}>
        <Miniature item={item} cover={covers.get(item.id)} />
      </div>
    })}
  </div>
}

