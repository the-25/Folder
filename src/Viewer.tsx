import {downloadFile} from './downloads'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, Copy, Download, FileText, Minus, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Item } from './library'
import { Media, mediaType } from './Media'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { SitePreview } from './SitePreview'
import { documentPreview } from './DocumentPreview'
import { CodeView } from './CodeView'
import './viewer.css'

type ViewerProps = {
  item: Item
  en: boolean
  onClose: () => void
  onDelete: () => void
  onText: (text: string) => Promise<boolean>
}

function safeLink(value: string) {
  try {
    const url = new URL(value.trim())
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch { /* Keep malformed URLs as plain text. */ }
}

function imageBytes(image: HTMLImageElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) return reject()
    context.drawImage(image, 0, 0)
    canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png')
  })
}

export function Viewer(props: ViewerProps) {
  return <Material key={props.item.id} {...props} />
}

function Material({ item, en, onClose, onDelete, onText }: ViewerProps) {
  const t = (ru: string, english: string) => en ? english : ru
  const dialog = useRef<HTMLDialogElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const timer = useRef<number>(0)
  const [source, setSource] = useState('')
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { file, text, kind } = item
  const link = kind === 'link' ? safeLink(text) : undefined

  const photo = kind === 'image' && !!file && !failed
  const pdf = file && (file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(file.name)))

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    const card = document.querySelector('article[data-id="' + CSS.escape(item.id) + '"]')
    if (card && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from = card.getBoundingClientRect()
      const to = node.getBoundingClientRect()
      const x = from.left + from.width / 2 - to.left - to.width / 2
      const y = from.top + from.height / 2 - to.top - to.height / 2
      const scale = Math.min(1, Math.max(.28, from.width / to.width))
      node.animate([
        { transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')', opacity: .2 },
        { transform: 'none', opacity: 1 }
      ], { duration: 260, easing: 'cubic-bezier(.18,.8,.22,1)' })
    }
    return () => { node.close(); clearTimeout(timer.current) }
  }, [item.id])

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(pdf ? file.slice(0, file.size, 'application/pdf') : file)
    setSource(url)
    return () => URL.revokeObjectURL(url)
  }, [file, pdf])

  useLayoutEffect(() => {
    const area = stage.current
    if (area) {
      area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2
      area.scrollTop = (area.scrollHeight - area.clientHeight) / 2
    }
  }, [zoom])

  const editing = draft !== null
  useEffect(() => {
    if (editing) editor.current?.focus()
  }, [editing])

  function close() {
    if (busy) return
    if (editing && draft !== text) {
      setError(t('Сохраните изменения или нажмите «Отмена».', 'Save your changes or choose Cancel.'))
      editor.current?.focus()
    } else onClose()
  }

  async function save() {
    if (busy || !draft?.trim()) return
    setBusy(true)
    setError('')
    try {
      if (await onText(draft)) setDraft(null)
      else setError(t('Не удалось сохранить. Повторите попытку.', 'Could not save. Try again.'))
    } catch {
      setError(t('Не удалось сохранить. Повторите попытку.', 'Could not save. Try again.'))
    } finally { setBusy(false) }
  }

  async function copy() {
    setError('')
    try {
      if (file && image.current) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': imageBytes(image.current) })])
      } else await navigator.clipboard.writeText(text)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError(t('Не удалось скопировать в буфер обмена.', 'Could not copy to clipboard.'))
    }
  }

  function preview() {
    if (draft !== null) return <textarea ref={editor} aria-label={t('Текст', 'Text')} readOnly={busy}
      spellCheck={kind !== 'code'} value={draft} onChange={e => setDraft(e.target.value)} />
    if (link) return <SitePreview key={link.href} link={link} en={en} snapshot={item.snapshot}/>
    if (!file && kind === 'code') return <CodeView text={text} language={item.detail} en={en}/>
    if (!file) return <div className="sv-text">
      {kind === 'color' && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(text.trim()) &&
        <div className="sv-color" style={{ backgroundColor: text.trim() }} />}
      <pre>{text}</pre>
    </div>
    if (!source) return null
    if (photo) return <div className="sv-stage" ref={stage}>
      <img ref={image} src={source} alt={item.title} onError={() => setFailed(true)}
        style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}
        onDoubleClick={() => setZoom(zoom === 1 ? 2 : 1)} />
    </div>
    if (pdf) return <iframe title={item.title} src={source} />
    if (mediaType(file)) return <Media file={file} en={en} expanded />
    const document = documentPreview(file,en)
    if (document) return document
    return <div className="sv-file">
      <FileText size={52} strokeWidth={1.2} />
      {file.name}
      <small>{t('Предпросмотр недоступен', 'Preview unavailable')}</small>
    </div>
  }

  const closeLabel = t('Закрыть', 'Close')
  const trashLabel = t('В корзину', 'Move to trash')
  return <dialog className="sv" ref={dialog} aria-labelledby="sv-title"
    onCancel={e => { e.preventDefault(); close() }}
    onClick={e => {
      if (e.target !== e.currentTarget) return
      const r = e.currentTarget.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
    }}
    onKeyDown={e => {
      if (editing && (e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault()
        void save()
      }
    }}>
    <div className="sv-bar">
      <h2 id="sv-title" title={item.title}>{item.title}</h2>
      {file && <small>{new Intl.NumberFormat(en ? 'en' : 'ru').format(file.size)} {t('Б', 'B')}</small>}
      <button onClick={close} aria-label={closeLabel} title={closeLabel}><X /></button>
    </div>
    <div className="sv-view">{preview()}</div>
    {error && <div className="sv-error" role="alert">{error}</div>}
    <div className="sv-actions">
      {draft !== null ? <>
        <button disabled={busy} onClick={() => { setDraft(null); setError('') }}>{t('Отмена', 'Cancel')}</button>
        <button className="sv-primary" disabled={busy || !draft.trim()} onClick={save}><Check />{t('Сохранить', 'Save')}</button>
      </> : <>
        {!item.trashed && <button className="sv-remove" title={trashLabel} aria-label={trashLabel} onClick={onDelete}><Trash2 /></button>}
        {photo && <div className="sv-zoom">
          <button aria-label={t('Уменьшить', 'Zoom out')} disabled={zoom <= 1} onClick={() => setZoom(zoom - .5)}><Minus /></button>
          <button onClick={() => setZoom(1)} title={t('Вписать', 'Fit')}>{zoom * 100}%</button>
          <button aria-label={t('Увеличить', 'Zoom in')} disabled={zoom >= 4} onClick={() => setZoom(zoom + .5)}><Plus /></button>
        </div>}
        {!file && <button onClick={() => { setDraft(text); setError('') }}><Pencil />{t('Изменить', 'Edit')}</button>}
        {(!file || photo) && <button onClick={copy} aria-live="polite">
          {copied ? <><Check />{t('Скопировано', 'Copied')}</> : <><Copy />{t('Копировать', 'Copy')}</>}
        </button>}
        {link && <a className="sv-primary" href={link.href} target="_blank" rel="noopener noreferrer"
          title={link.hostname}
          onClick={event=>{
            if (!isTauri()) return
            event.preventDefault()
            setError('')
            void invoke('open_site',{url:link.href}).catch(()=>setError(t('Не удалось открыть браузер. Скопируйте ссылку.','Could not open browser. Copy the link.')))
          }}>
          <ArrowUpRight />{t('Открыть сайт', 'Open site')}
        </a>}
        {file && source && <button className="sv-primary" onClick={()=>void downloadFile(file,en)}>
          <Download />{t('Скачать оригинал', 'Download original')}
        </button>}
      </>}
    </div>
  </dialog>
}


