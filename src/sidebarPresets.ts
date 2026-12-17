import {
  CodeXml, Droplet, FileArchive, FileText, Film, FolderClosed, Heart, Image, LayoutGrid,
  Link2, Music, StickyNote, Trash2,
} from 'lucide-react'
import type { Item } from './library'

export const filters = {
  all: [LayoutGrid, 'Все материалы', 'All items'],
  favorite: [Heart, 'Понравилось', 'Liked'],
  link: [Link2, 'Ссылки', 'Links'],
  note: [StickyNote, 'Заметки', 'Notes'],
  image: [Image, 'Изображения', 'Images'],
  code: [CodeXml, 'Код', 'Code'],
  color: [Droplet, 'Цвета', 'Colors'],
  file: [FolderClosed, 'Файлы', 'Files'],
  audio: [Music, 'Аудио', 'Audio'],
  video: [Film, 'Видео', 'Video'],
  pdf: [FileText, 'PDF', 'PDF'],
  archive: [FileArchive, 'Архивы', 'Archives'],
  trash: [Trash2, 'Корзина', 'Trash'],
} as const

const initialTypes = ['link', 'note', 'image', 'code', 'color', 'file'] as const
const fileTypes = ['audio', 'video', 'pdf', 'archive'] as const
export const types = [...initialTypes, ...fileTypes] as const
export type TypeKey = typeof types[number]

export function readTypes(): TypeKey[] {
  try {
    const saved = JSON.parse(localStorage.getItem('stash.types') ?? 'null')
    if (Array.isArray(saved)) return [...new Set(saved.filter((key): key is TypeKey => types.some(type => type === key)))]
  } catch { /* Use the original sidebar when preferences are unavailable. */ }
  return [...initialTypes]
}

export function fileExtension(item: Item) {
  const name = item.file?.name || item.title
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function fileType(item: Item) {
  const mime = item.file?.type ?? ''
  const extension = fileExtension(item)
  if (item.kind === 'image' || mime.startsWith('image/') || /^(png|jpe?g|gif|webp|svg|avif|bmp|ico|heic|tiff?)$/.test(extension)) return 'image'
  if (mime.startsWith('video/') || /^(mp4|mov|webm|mkv|avi|m4v)$/.test(extension)) return 'video'
  if (mime.startsWith('audio/') || /^(mp3|wav|ogg|flac|m4a|aac|opus)$/.test(extension)) return 'audio'
  if (mime === 'application/pdf' || extension === 'pdf') return 'pdf'
  if (/^(zip|rar|7z|tar|gz|bz2|xz|tgz)$/.test(extension)) return 'archive'
  return 'other'
}

// A format shortcut is a subset of Files. Keep the original item kind intact.
export function shortcut(item: Item) {
  if (item.kind !== 'file' || !item.file) return
  const category = fileType(item)
  return category === 'other' || category === 'image' ? undefined : category
}

export function matchesType(item: Item, key: string): boolean {
  return item.kind === key || shortcut(item) === key
}

