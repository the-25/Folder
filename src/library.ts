import { classify, type Kind } from './classify'

export type Item = {
  id: string
  kind: Kind
  title: string
  detail: string
  text: string
  file?: File
  snapshot?: string

  saved: number
  favorite: boolean
  pinned?: boolean
  collection?: string
  trashed?: boolean
  tone?: string
}

export function createItem(input: string | File): Item {
  const base = { id: crypto.randomUUID(), saved: Date.now(), favorite: false }
  if (typeof input === 'string') {
    return { ...base, ...classify(input), text: input }
  }
  return {
    ...base,
    kind: input.type.startsWith('image/') ? 'image' : 'file',
    file: input,
    title: input.name,
    text: '',
    detail: new Intl.NumberFormat('ru-RU').format(input.size) + ' Б'
  }
}

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('stash', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('items', { keyPath: 'id' })
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export async function readLibrary(): Promise<Item[]> {
  const db = await database
  return new Promise((resolve, reject) => {
    const request = db.transaction('items').objectStore('items').getAll()
    request.onsuccess = () => resolve(request.result.sort((a, b) => b.saved - a.saved))
    request.onerror = () => reject(request.error)
  })
}

export async function updateItem(id: string, patch: Partial<Item>, erase: boolean): Promise<Item> {
  const db = await database
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('items', 'readwrite')
    const store = transaction.objectStore('items')
    const request = store.get(id)
    let updated: Item
    request.onsuccess = () => {
      if (!request.result) return transaction.abort()
      updated = { ...request.result, ...patch }
      if (erase) store.delete(id)
      else store.put(updated)
    }
    transaction.oncomplete = () => resolve(updated)
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function writeLibrary(items: Item[]) {
  const db = await database
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('items', 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
    const store = transaction.objectStore('items')
    try {
      for (const item of items) store.add(item)
    } catch (error) {
      transaction.abort()
      reject(error)
    }
  })
}

export async function updateCollection(name:string, next:string | null) {
  const db = await database
  return new Promise<void>((resolve,reject) => {
    const tx = db.transaction('items','readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const request = tx.objectStore('items').openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const entry:Item = cursor.value
      if (entry.collection === name) cursor.update({...entry,collection:next ?? undefined})
      cursor.continue()
    }
  })
}



