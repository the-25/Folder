import type { CSSProperties } from 'react'

export type Appearance = {
  night?: boolean
  placement?: 'icon' | 'row'
  image?: Blob | 'mountain'
  url?: string
  blur: number
  shade: number
  opacity: number
  sat: number
  glass: boolean
  x: number
  y: number
  zoom: number
  color: string
  tint: number
}

export const defaults: Appearance = {
  blur: 6, shade: 12, opacity: 65, sat: 105, glass: false,
  x: 50, y: 50, zoom: 100, color: '#bd6946', tint: 0
}

export function withUrl(value: Appearance): Appearance {
  const { image } = value
  return { ...value, url: image === 'mountain' ? '/mountain.jpg' : image ? URL.createObjectURL(image) : undefined }
}

export function release(value?: Appearance) {
  if (value?.url?.startsWith('blob:')) URL.revokeObjectURL(value.url)
}

export function imageStyle(value: Appearance): CSSProperties {
  const { color, tint, x, y, zoom, url } = value
  const overlay = color + Math.round(tint * 255 / 100).toString(16).padStart(2,'0')
  const position = x + '% ' + y + '%'
  return {
    backgroundColor: color,
    backgroundImage: url ? 'linear-gradient('+overlay+','+overlay+'),url("'+url+'")' : undefined,
    backgroundSize: 'cover', backgroundPosition: position,
    transform: 'scale('+zoom/100+')', transformOrigin: position,
  }
}

// Store a display copy only. No filesystem paths, metadata or external image references.
export async function prepareImage(file: File, background: boolean): Promise<Blob> {
  if (!file.size || file.size > 48 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/i.test(file.type)) throw Error('image')
  const bitmap = await createImageBitmap(file)
  try {
    const limit = background ? 3200 : 2560
    const scale = Math.min(1, limit / Math.max(bitmap.width,bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('canvas')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
    return await new Promise<Blob>((resolve,reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(Error('encode')), 'image/webp', background ? .91 : .97))
  } finally { bitmap.close() }
}

export type Group = 'background' | 'item' | 'folder'
export type Styles = Record<Group, Map<string,Appearance>>
export const emptyStyles = (): Styles => ({ background:new Map(), item:new Map(), folder:new Map() })

// A separate database leaves the library at v1, including for previous builds.
let database: Promise<IDBDatabase> | undefined
function open() {
  return database ??= new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open('stash-appearance',1)
    request.onupgradeneeded = () => request.result.createObjectStore('styles')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => { database = undefined; reject(request.error) }
  })
}

export async function readStyles(): Promise<Styles> {
  const db = await open()
  return new Promise((resolve,reject) => {
    const styles = emptyStyles()
    const tx = db.transaction('styles')
    const request = tx.objectStore('styles').openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const [group,id] = cursor.key as [Group,string]
      styles[group].set(id,withUrl(cursor.value))
      cursor.continue()
    }
    tx.oncomplete = () => resolve(styles)
    tx.onabort = () => reject(tx.error)
  })
}

export async function writeStyle(group: Group,id: string,value?: Appearance,oldId?: string) {
  const db = await open()
  return new Promise<void>((resolve,reject) => {
    const tx = db.transaction('styles','readwrite')
    const store = tx.objectStore('styles')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    try {
      if (value) {
        const {url,...data} = value
        store.put(data,[group,id])
      } else store.delete([group,id])
      if (oldId !== undefined && oldId !== id) store.delete([group,oldId])
    } catch (reason) { tx.abort(); reject(reason) }
  })
}

