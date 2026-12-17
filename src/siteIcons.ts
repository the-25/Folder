import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

const active = new Map<string,Promise<string | undefined>>()
const failures = new Map<string,number>()
const queue: (() => void)[] = []
let running = 0
let db: Promise<IDBDatabase> | undefined

function cache() {
  db ??= new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open('stash-site-icons',2)
    request.onupgradeneeded = ({oldVersion}) => {
      const icons = oldVersion === 0 ? request.result.createObjectStore('icons') :
        request.transaction!.objectStore('icons')
      if (oldVersion === 1) icons.delete(IDBKeyRange.bound('identity:', 'identity;', false, true))
      request.result.createObjectStore('previews').createIndex('saved', 'saved')
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close()
        db = undefined
      }
      db = Promise.resolve(request.result)
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('The site cache is open in an older window'))
  })
  return db
}

type Icon = {src:string, saved:number, fields?:SiteMetadata}

async function read(host:string) {
  const database = await cache()
  return new Promise<Icon | undefined>((resolve,reject) => {
    const req = database.transaction('icons').objectStore('icons').get(host)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function fetchIcon(host:string) {
  if (running >= 4) await new Promise<void>(resolve => queue.push(resolve))
  running++
  try {
    let fields: SiteMetadata | undefined
    const onMetadata = new Channel<SiteMetadata>(data => {
      fields = data
      showIdentity(host,data)
    })
    const bytes = await invoke<ArrayBuffer>('site_icon',{host,onMetadata})
    const svg = new TextDecoder().decode(bytes.slice(0,1024)).includes('<svg')
    const url = URL.createObjectURL(new Blob([bytes],{type:svg ? 'image/svg+xml' : 'application/octet-stream'}))
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 144
      const scale = 144 / Math.max(image.naturalWidth,image.naturalHeight)
      const w = image.naturalWidth * scale
      const h = image.naturalHeight * scale
      canvas.getContext('2d')!.drawImage(image,(144-w)/2,(144-h)/2,w,h)
      const src = canvas.toDataURL('image/png')
      const database = await cache().catch(() => undefined)
      database?.transaction('icons','readwrite').objectStore('icons').put({src,saved:Date.now(),fields},host)
      return src
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch {
    failures.set(host,Date.now())
    return undefined
  } finally {
    running--
    queue.shift()?.()
  }
}

export function useSiteIcon(host:string) {
  const [icon,setIcon] = useState<Icon & {host:string}>()
  useEffect(() => {
    if (!isTauri() || !host) return
    let disposed = false
    async function load() {
      const stored = await read(host).catch(() => undefined)
      if (disposed) return
      if (stored) {
        if (stored.fields) showIdentity(host,stored.fields)
        setIcon({...stored,host})
        if (Date.now()-stored.saved < 30*86400000) return
      }
      if (Date.now()-(failures.get(host) ?? 0) < 300000) return
      let pending = active.get(host)
      if (!pending) {
        pending = fetchIcon(host).finally(() => active.delete(host))
        active.set(host,pending)
      }
      const src = await pending
      if (src && !disposed) setIcon({host,src,saved:Date.now()})
    }
    void load()
    return () => { disposed = true }
  },[host])
  return icon?.host === host ? icon.src : undefined
}

type Tint = {background:string, plate:string}
const palette = new Map<string,Tint>()
export function siteTint(img:HTMLImageElement) {
  const cached = palette.get(img.src)
  if (cached) return cached
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=24
  const ctx=canvas.getContext('2d')
  if (!ctx) return
  ctx.drawImage(img,0,0,24,24)
  const pixels=ctx.getImageData(0,0,24,24).data
  let visible=0, light=0, colored=0
  const bins = new Map<number,number[]>()
  for (let i=0;i<pixels.length;i+=4) {
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2]
    const a=pixels[i+3]
    if (!a) continue
    visible+=a
    light+=a*(.2126*r+.7152*g+.0722*b)
    if (Math.max(r,g,b)-Math.min(r,g,b)<24) continue
    colored+=a
    // Keep distinct hues separate so multicolour logos don't turn muddy.
    const key=(r>>5)*64+(g>>5)*8+(b>>5)
    const bin=bins.get(key) ?? [0,0,0,0]
    bin[0]+=a*r; bin[1]+=a*g; bin[2]+=a*b; bin[3]+=a
    bins.set(key,bin)
  }
  if (!visible) return
  let background='#181818'
  if (colored>=visible*.06) {
    const [r,g,b,weight]=[...bins.values()].sort((a,b)=>b[3]-a[3])[0]
    const scale=Math.min(1/weight,170/Math.max(r,g,b))
    background='rgb('+[r,g,b].map(c=>Math.round(c*scale)).join(' ')+')'
  }
  const tint={background,plate:light/visible>155 ? '#242424' : '#fff'}
  if (palette.size>=128) palette.delete(palette.keys().next().value!)
  palette.set(img.src,tint)
  return tint
}

type SiteMetadata = [title: string, description: string, color: string]
type SitePreviewResponse = [...SiteMetadata, art: string | null, hasImage: boolean]
type PreviewPage = { title: string, description: string, color?: string, art?: string, incomplete?: boolean }
type SavedPreview = { page?: PreviewPage, saved: number }
type PreviewRequest = { progress?: PreviewPage, done: Promise<void> }

const previewLimit = 12
const diskPreviewLimit = 256
const previewLifetime = 7 * 86400000
const failedPreviewLifetime = 5 * 60000
const previews = new Map<string, SavedPreview>()
const previewReads = new Map<string, Promise<SavedPreview | undefined>>()
const previewRequests = new Map<string, PreviewRequest>()
const updates = new EventTarget()
const identities = new Map<string,PreviewPage>()
function showIdentity(host:string, fields:SiteMetadata) {
  const page = previewMetadata(fields)
  if (!page.title && !page.description && !page.color) return
  identities.set(host, {...page,incomplete:true})
  updates.dispatchEvent(new Event(host))
}
let prefetches = 0
const savedQueue = new Set<string>()

function rememberPreview(host: string, entry: SavedPreview) {
  previews.delete(host)
  previews.set(host, entry)
  if (previews.size > previewLimit) {
    const oldest = previews.keys().next().value!
    previews.delete(oldest)
    updates.dispatchEvent(new Event(oldest))
  }
  updates.dispatchEvent(new Event(host))
}

function storePreview(host: string, entry: SavedPreview) {
  void cache().then(database => {
    const store = database.transaction('previews', 'readwrite').objectStore('previews')
    store.put(entry, host)
    const count = store.count()
    count.onsuccess = () => {
      let excess = count.result - diskPreviewLimit
      if (excess <= 0) return
      const request = store.index('saved').openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        cursor.delete()
        if (--excess > 0) cursor.continue()
      }
    }
  }).catch(() => {})
}

function readPreview(host: string) {
  const entry = previews.get(host)
  if (entry) return Promise.resolve(entry)
  let pending = previewReads.get(host)
  if (!pending) {
    pending = cache().then(database => new Promise<SavedPreview | undefined>((resolve, reject) => {
      const request = database.transaction('previews').objectStore('previews').get(host)
      request.onsuccess = () => {
        if (request.result && !previews.has(host)) rememberPreview(host, request.result)
        resolve(previews.get(host))
      }
      request.onerror = () => reject(request.error)
    })).catch(() => undefined).finally(() => previewReads.delete(host))
    previewReads.set(host, pending)
  }
  return pending
}

function previewMetadata([title, description, color]: SiteMetadata): PreviewPage {
  return {
    title: title.includes('\ufffd') ? '' : title,
    description: description.includes('\ufffd') ? '' : description,
    color: /^#([\da-f]{3}|[\da-f]{6})$/i.test(color) ? color : undefined,
  }
}

async function loadSitePreview(host: string, mode: 'hover' | 'open' | 'retry') {
  if (!host || !isTauri()) return Promise.resolve()
  const pending = previewRequests.get(host)
  if (pending) return pending.done

  async function load() {
    const stored = await readPreview(host)
    const lifetime = !stored?.page || stored.page.incomplete ? failedPreviewLifetime : previewLifetime
    const fresh = stored && Date.now() - stored.saved < lifetime
    if (fresh && (mode === 'hover' || (mode === 'open' && stored.page && !stored.page.incomplete))) return

    try {
      const onMetadata = new Channel<SiteMetadata>(response => {
        if (previewRequests.get(host) !== request) return
        request.progress = {...previewMetadata(response), art: stored?.page?.art}
        updates.dispatchEvent(new Event(host))
      })
      const [title, description, color, art, hasImage] = await invoke<SitePreviewResponse>('site_preview', {host, onMetadata})
      const page = previewMetadata([title, description, color])
      if (art) {
        const image = new Image()
        image.src = art
        await image.decode()
      }
      page.art = art ?? stored?.page?.art
      page.incomplete = (hasImage && !art) || !page.title && !page.description && !page.art
      request.progress = undefined
      const usable = page.title || page.description || page.art || page.color
      const entry = {page: usable ? page : undefined, saved: Date.now()}
      if (!usable && stored?.page) throw new Error('Empty site preview')
      rememberPreview(host, entry)
      if (usable) storePreview(host, entry)
    } catch {
      const previous = request.progress ?? stored?.page
      request.progress = undefined
      rememberPreview(host, {page: previous && {...previous, incomplete: true}, saved: Date.now()})
    }
  }

  const request: PreviewRequest = {done: load().finally(() => previewRequests.delete(host))}
  previewRequests.set(host, request)
  return request.done
}

export function prefetchSitePreview(host: string) {
  if (prefetches >= 2 || previewRequests.has(host) || !isTauri() || savedQueue.has(host)) return
  prefetches++
  void loadSitePreview(host,'hover').finally(() => { prefetches--; drainQueue() })
}

function drainQueue() {
  while (prefetches < 2 && savedQueue.size) {
    const host = savedQueue.values().next().value!
    savedQueue.delete(host)
    prefetches++
    void loadSitePreview(host,'open').finally(() => { prefetches--; drainQueue() })
  }
}

export function prepareSavedLink(item:{kind:string,text:string}) {
  if (!isTauri() || item.kind !== 'link') return
  const url = URL.parse(item.text.trim())
  if (!url || url.username || url.password || previewRequests.has(url.hostname)) return
  savedQueue.add(url.hostname)
  drainQueue()
}

export async function openSitePreview(host:string, signal:AbortSignal, force=false) {
  await loadSitePreview(host,force ? 'retry' : 'open')
  const page = previews.get(host)?.page
  if (signal.aborted || (page && !page.incomplete)) return
  // A hover or an earlier visit may have failed. Retry once while still open.
  await new Promise(resolve => window.setTimeout(resolve,400))
  if (!signal.aborted) await loadSitePreview(host,'retry')
}

export function useCachedSitePreview(host: string) {
  const subscribe = useCallback((update: () => void) => {
    updates.addEventListener(host, update)
    return () => updates.removeEventListener(host, update)
  }, [host])
  const snapshot = useCallback(() => previewRequests.get(host)?.progress ?? previews.get(host)?.page ?? identities.get(host), [host])
  useEffect(() => {
    if (host && isTauri()) void readPreview(host)
  }, [host])
  return useSyncExternalStore(subscribe, snapshot)
}
