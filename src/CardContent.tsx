import { CodeText } from './CodeView'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Archive, ArrowUpRight, CodeXml, File, FileText, Image, Music, NotebookPen, Video } from 'lucide-react'
import { SiteCover } from './SiteCover'
import { prefetchSitePreview, useCachedSitePreview } from './siteIcons'
import { FileCover, ZipAttachments } from './FileCover'
import { Media, mediaType } from './Media'
import { imageStyle, type Appearance } from './appearance'
import type { Item } from './library'
import './card-content.css'

type CardProps = { item: Item, en: boolean, onText: (text: string) => void, cover?: Appearance }

function CustomCover({ cover, children }: { cover: Appearance, children?: ReactNode }) {
  return <div className="cc-cover cc-custom-cover"><div style={imageStyle(cover)} aria-hidden="true" />{children}</div>
}

function LinkCard({ item, cover }: Pick<CardProps, 'item' | 'cover'>) {
  const domain = item.detail
  let title = item.title
  const host = new URL(item.text.trim()).hostname
  const identity = useCachedSitePreview(host)
  const hover = useRef<number | undefined>(undefined)
  function cancelPrefetch() {
    window.clearTimeout(hover.current)
    hover.current = undefined
  }
  useEffect(() => cancelPrefetch, [host])
  let art = <SiteCover domain={host} theme={identity?.color}/>
  if (item.snapshot) {
    art = <div className="cc-cover"><img src={item.snapshot} loading="lazy" alt="" style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'top'}}/></div>
  } else if (title === domain) {
    title = identity?.title || item.text.trim()
  }
  return <div
    onPointerEnter={event => {
      if (item.snapshot || event.pointerType === 'touch' || event.buttons || hover.current !== undefined) return
      hover.current = window.setTimeout(() => {
        hover.current = undefined
        prefetchSitePreview(host)
      }, 90)
    }}
    onPointerLeave={cancelPrefetch} onPointerDown={cancelPrefetch}>
    {cover?.image ? <CustomCover cover={cover} /> : art}
    <div className="cc-foot"><div><strong>{title}</strong><small>{domain}</small></div><ArrowUpRight /></div>
  </div>
}

function NoteCard({ item, en, onText }: CardProps) {
  const lines = item.text.split(/(\r\n|\r|\n)/, 15)
  const date = new Date(item.saved).toLocaleDateString(en ? 'en-US' : 'ru-RU', { month: 'short', day: 'numeric' })
  let offset = 0
  return <div className="cc-note">
    <div className="cc-lines">
      {lines.map((line, index) => {
        const start = offset
        offset += line.length
        if (index % 2 || !line.trim()) return null
        const match = /^(\s*[-*] +\[)([ xX])\]\s*(.*)$/.exec(line)
        if (!match) return index === 0
          ? <strong key={index}>{line.replace(/^#+\s+/, '')}</strong>
          : <p key={index}>{line}</p>
        const at = start + match[1].length
        return <label key={index} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
          <input type="checkbox" checked={match[2] !== ' '} onChange={event => {
            const value = event.currentTarget.checked ? 'x' : ' '
            onText(item.text.slice(0, at) + value + item.text.slice(at + 1))
          }} />
          <span>{match[3]}</span>
        </label>
      })}
    </div>
    <div className="cc-meta"><NotebookPen size={16} />{en ? 'Note' : 'Заметка'}<time>{date}</time></div>
  </div>
}

function CodeCard({ item, en }: Pick<CardProps, 'item' | 'en'>) {
  const body = item.text.trim().slice(0, 1800).replace(/^```[^\n]*\n/, '').replace(/\n```$/, '')
  return <div className="cc-code">
    <div className="cc-meta"><CodeXml size={19} />{item.detail || (en ? 'Code' : 'Код')}</div>
    <pre><CodeText text={body} language={item.detail}/></pre>
  </div>
}

function FileCard({ item, en, cover }: Pick<CardProps, 'item' | 'en' | 'cover'>) {
  const file = item.file
  const type = file?.type || ''
  const ext = item.title.match(/\.([a-z0-9]{1,10})$/i)?.[1].toUpperCase() || ''
  const image = item.kind === 'image' || type.startsWith('image/')
  const media = file && mediaType(file)
  const pdf = ext === 'PDF' || type === 'application/pdf'
  const archive = /^(ZIP|RAR|7Z|TAR|GZ)$/.test(ext)
  const zip = ext === 'ZIP' ? file : undefined
  const Icon = image ? Image : media === 'video' ? Video : media === 'audio' ? Music : pdf ? FileText : archive ? Archive : File
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file || !image) return
    const source = URL.createObjectURL(file)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [file, image])
  const bytes = file?.size ?? 0
  const unit = bytes < 1024 ? 'byte' : bytes < 1048576 ? 'kilobyte' : 'megabyte'
  const divisor = {byte:1, kilobyte:1024, megabyte:1048576}[unit]
  const size = file ? new Intl.NumberFormat(en ? 'en-US' : 'ru-RU', {
    style:'unit', unit, maximumFractionDigits:1
  }).format(bytes / divisor) : item.detail
  return <div className={cover?.image ? 'cc-file cc-file-with-cover' : 'cc-file'}>
    {cover?.image ? <CustomCover cover={cover}>{zip && <ZipAttachments file={zip} en={en} />}</CustomCover> :
      image && url && <img src={url} loading="lazy" alt={item.title} onError={() => setUrl('')} />}
    {media && file && <Media file={file} en={en} covered={!!cover?.image}/>}
    {!cover?.image && !media && !image && <FileCover ext={ext} tone={item.tone} zip={zip} en={en} />}
    <div className="cc-foot"><Icon /><div><strong>{item.title}</strong><small>{[ext, size].filter(Boolean).join(' · ')}</small></div></div>
  </div>
}

function Swatch({item, en}: Pick<CardProps, 'item' | 'en'>) {
  const hex = item.text.trim().slice(1)
  const full = hex.length <= 4 ? [...hex].map(char => char + char).join('') : hex
  const alpha = full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1
  const [r,g,b] = [0,2,4].map(start => {
    const channel = parseInt(full.slice(start, start + 2), 16) / 255
    return (1 - alpha + channel * alpha) ** 2.2
  })
  const color = r * .2126 + g * .7152 + b * .0722 > .18 ? '#15201b' : '#fff'
  return <div className="cc-swatch">
    <div style={{ backgroundColor:item.text.trim(), color }}>
      <small>{en ? 'Color' : 'Цвет'}</small><strong>{item.title}</strong>
    </div>
  </div>
}

export function CardContent(props: CardProps) {
  switch (props.item.kind) {
    case 'link': return <LinkCard item={props.item} cover={props.cover} />
    case 'note': return <NoteCard {...props} />
    case 'code': return <CodeCard {...props} />
    case 'color': return <Swatch {...props} />
    default: return <FileCard {...props} />
  }
}

