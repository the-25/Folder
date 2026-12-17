import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Box, CodeXml, FileText, Music, PenTool, Type } from 'lucide-react'
import { zipPreview } from './zipPreview'
import './file-cover.css'

const families = [
  { name: 'document', tint: '#356cce', extensions: ['DOCX', 'DOC', 'ODT', 'RTF', 'PAGES', 'DOTX'] },
  { name: 'slides', tint: '#d86224', extensions: ['PPTX', 'PPT', 'PPSX', 'ODP', 'KEY'] },
  { name: 'table', tint: '#148157', extensions: ['XLSX', 'XLS', 'XLSM', 'ODS', 'CSV', 'TSV', 'NUMBERS'] },
  { name: 'pdf', tint: '#cb3643', extensions: ['PDF'] },
  { name: 'archive', tint: '#b37916', extensions: ['ZIP', '7Z', 'RAR', 'TAR', 'GZ', 'BZ2', 'XZ', 'TGZ', 'ZST'] },
  { name: 'code', tint: '#6b56b5', extensions: ['JS', 'TS', 'TSX', 'JSX', 'CSS', 'HTML', 'JSON', 'PY', 'RS', 'JAVA', 'XML', 'SQL', 'YAML', 'YML', 'C', 'CPP'] },
  { name: 'design', tint: '#b83e81', extensions: ['FIG', 'SKETCH', 'AI', 'PSD', 'INDD', 'XD', 'EPS'] },
  { name: 'font', tint: '#6049ae', extensions: ['OTF', 'TTF', 'WOFF', 'WOFF2'] },
  { name: 'package', tint: '#437281', extensions: ['EXE', 'MSI', 'DMG', 'PKG', 'ISO', 'APK', 'DEB'] },
  { name: 'music', tint: '#a63c77', extensions: ['MID', 'MIDI', 'FLP', 'ALS'] },
  { name: 'text', tint: '#437792', extensions: ['TXT', 'MD', 'LOG', 'EPUB'] },
] as const

type Family = typeof families[number]['name'] | 'generic'

function PaperArt({ family }: { family: Family }) {
  switch (family) {
    case 'document':
      return <svg viewBox="0 0 80 80" fill="currentColor">
        <path d="M5 44h70v4H5zm0 12h52v4H5zm0 12h62v4H5z" opacity=".36"/>
        <text x="4" y="25" fontSize="32" fontFamily="Georgia" fontWeight="bold">Aa</text>
        <path d="M5 32h70v4H5z"/>
      </svg>
    case 'slides':
      return <svg viewBox="0 0 80 80" fill="currentColor">
        <path d="M29 18a25 25 0 1 0 25 25H29Z" opacity=".28"/>
        <path d="M34 13a25 25 0 0 1 25 25H34Z"/>
        <path d="M29 43h25a25 25 0 0 1-12 21Z" opacity=".55"/>
        <path d="M64 53h5v15h-5zm9-9h5v24h-5z"/>
      </svg>
    case 'table':
      return <svg viewBox="0 0 80 80" fill="currentColor">
        <rect x="3" y="11" width="74" height="60" rx="4" opacity=".16"/>
        <path d="M3 23V15q0-4 4-4h66q4 0 4 4v8Z"/>
        <path stroke="white" strokeWidth="2" d="M3 23H77M3 39H77M3 55H77M27 11V71M52 11V71"/>
        <rect x="27" y="39" width="25" height="16" stroke="currentColor" strokeWidth="3" fill="white"/>
        <path d="M49 52h6v6h-6z"/>
      </svg>
    case 'pdf':
      return <svg viewBox="0 0 80 80" fill="currentColor">
        <path d="M4 9h38v5H4zm0 12h70v3H4zm0 8h56v3H4z" opacity=".45"/>
        <rect x="4" y="40" width="70" height="33" rx="2" opacity=".12"/>
        <circle cx="57" cy="49" r="5"/>
        <path d="M4 73l21-25 16 17 8-7 14 15Z"/>
        <path d="M31 73l17-17 12 11 7-6 7 7v5Z" opacity=".52"/>
      </svg>
    case 'archive':
      return <svg viewBox="0 0 80 80" fill="currentColor">
        {Array.from({length: 8}, (_, index) =>
          <rect key={index} x={index % 2 ? 39 : 28} y={index * 6} width="13" height="5" rx="1" />
        )}
        <path fillRule="evenodd" d="M30 49h20l4 20q1 7-6 7H32q-7 0-6-7Zm5 13-1 7h12l-1-7Z"/>
      </svg>
    default: {
      const Icon = {code: CodeXml, design: PenTool, font: Type, package: Box, music: Music, text: FileText, generic: FileText}[family]
      return <Icon strokeWidth={1.55} />
    }
  }
}

export function ZipAttachments({ file, en }: { file: File, en: boolean }) {
  const list = useRef<HTMLUListElement>(null)
  const [preview, setPreview] = useState<{ file: File, names: string[] }>()

  useEffect(() => {
    const card = list.current?.closest('.board-card')
    if (!card) return
    let mounted = true
    let requested = false
    function load() {
      if (requested || card?.closest('.dragging')) return
      requested = true
      void zipPreview(file).then(names => {
        if (mounted) setPreview({ file, names })
      })
    }
    card.addEventListener('pointerenter', load)
    card.addEventListener('focusin', load)
    if (card.matches(':hover, :focus-within')) load()
    return () => {
      mounted = false
      card.removeEventListener('pointerenter', load)
      card.removeEventListener('focusin', load)
    }
  }, [file])

  return <ul className="zip-attachments" ref={list} aria-label={en ? 'Files in the archive' : 'Файлы в архиве'}>
    {preview?.file === file && preview.names.map((name, index) => {
      const dot = name.lastIndexOf('.')
      const ext = dot > 0 && /^\.[a-z\d]{1,10}$/i.test(name.slice(dot)) ? name.slice(dot) : ''
      return <li key={index}>
        <bdi>{ext ? name.slice(0, dot) : name}</bdi>{ext && <span>{ext}</span>}
      </li>
    })}
  </ul>
}

export function FileCover({ ext, tone, zip, en }: { ext: string, tone?: string, zip?: File, en: boolean }) {
  const format = families.find(({extensions}) => extensions.some(value => value === ext))
  const tint = tone || format?.tint || '#737789'
  return <div className="file-cover" style={{ '--file-tint': tint } as CSSProperties}>
    <div className="file-cover-stack" aria-hidden="true">
      <div className="file-cover-page">
        <PaperArt family={format?.name ?? 'generic'} />
      </div>
      <span className="file-cover-badge">{ext || 'FILE'}</span>
    </div>
    {zip && <ZipAttachments file={zip} en={en} />}
  </div>
}
