import {useEffect, useState} from 'react'
import {defaults, emptyStyles, readStyles, release, withUrl, writeStyle, type Appearance, type Group} from './appearance'
import {AppearanceEditor} from './AppearanceEditor'

type Draft = {group:Group, id:string, title:string, value:Appearance, night:boolean}

export function useAppearance(en:boolean, night:boolean, setNight:(next:boolean)=>void, report:(msg:string)=>void) {
  const [styles,setStyles] = useState(emptyStyles)
  const [loaded,ready] = useState(false)
  const [draft,setDraft] = useState<Draft>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [fallback] = useState(() => {
    let legacy = 0
    try { legacy = Number(localStorage.getItem('stash.glass')) } catch { /* Private storage unavailable. */ }
    return {...defaults,glass:legacy>0,opacity:legacy>0 ? Math.min(100,legacy) : defaults.opacity}
  })
  const failure = en ? 'Could not load appearance settings' : 'Не удалось открыть настройки оформления'
  useEffect(() => {
    readStyles().then(result => {setStyles(result);ready(true)}).catch(() => report(failure))
  },[])
  const active = styles.background.get('board') ?? fallback
  const saved = draft && styles[draft.group].get(draft.id)
  function open(group:Group,id:string,title:string) {
    if (!loaded) { report(failure); return }
    setError('')
    const value=styles[group].get(id) ?? (group==='background'?active:defaults)
    setDraft({group,id,title,night:group==='background' && id==='quick' ? value.night ?? night : night,value})
  }

  function change(value:Appearance) {
    if (!draft || busy) return
    const old = draft.value
    if (value.image !== old.image) {
      if (old.url !== saved?.url) release(old)
      value = withUrl(value)
    } else value = {...value,url:old.url}
    setDraft({...draft,value})
    setError('')
  }

  function cancel() {
    if (busy) return
    if (draft?.value.url !== saved?.url) release(draft?.value)
    setDraft(undefined)
  }

  async function save() {
    if (!draft || busy) return
    const {group,id,value} = draft
    const quick=group==='background' && id==='quick'
    const next = quick ? {...value,night:draft.night} : group==='background' || value.image ? value : undefined
    setBusy(true)
    try {
      await writeStyle(group,id,next)
      setStyles(previous => {
        const map = new Map(previous[group])
        if (next) map.set(id,next)
        else map.delete(id)
        return {...previous,[group]:map}
      })
      if (saved?.url !== next?.url) release(saved)
      if(!quick)setNight(draft.night)
      setDraft(undefined)
    } catch {
      setError(en?'Could not save. Check free space and retry.':'Не удалось сохранить. Проверьте свободное место и повторите.')
    } finally { setBusy(false) }
  }

  // Only called after the corresponding library transaction has committed.
  async function remove(group:'item'|'folder',id:string,rename?:string|null) {
    const value = styles[group].get(id)
    if (!value) return
    try {
      await writeStyle(group,rename || id,rename ? value : undefined,id)
    } catch {
      report(en?'Could not update the cover':'Не удалось обновить обложку')
    }
    if (!rename) release(value)
    setStyles(previous => {
      const map = new Map(previous[group])
      map.delete(id)
      if (rename) map.set(rename,value)
      return {...previous,[group]:map}
    })
  }

  function covers(group:'item'|'folder') {
    if (draft?.group!==group) return styles[group]
    const map = new Map(styles[group])
    if (draft.value.image) map.set(draft.id,draft.value)
    else map.delete(draft.id)
    return map
  }

  // Item ids are UUIDs. Namespacing presets keeps the existing v1 store readable by older builds.
  const items = covers('item')
  const typeCovers = new Map<string,Appearance>()
  for (const [id,value] of items) if (id.startsWith('type:')) typeCovers.set(id.slice(5),value)
  const editingQuick=draft?.group==='background' && draft.id==='quick'
  return {
    open, remove, night:editingQuick?night:draft?.night ?? night,
    background:draft?.group==='background' && !editingQuick?draft.value:active,
    quick:styles.background.get('quick') ?? active,
    quickPreview:editingQuick?{...draft.value,night:draft.night}:undefined,
    items, folders:covers('folder'), typeCovers,
    editor:draft && <AppearanceEditor en={en} title={draft.title} mode={draft.group==='background'?'background':'cover'}
      sidebar={draft.group==='folder' || (draft.group==='item' && draft.id.startsWith('type:'))}
      value={draft.value} night={draft.night} toggleNight={()=>setDraft({...draft,night:!draft.night})}
      busy={busy} error={error} onChange={change} onSave={save} onCancel={cancel}/>
  }
}

