import {DownloadSettings, DownloadStatus} from './downloads'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ArrowDownWideNarrow, ChevronRight, FolderOpen, Grid2X2, Grid3X3, LayoutGrid, PanelLeft, Paperclip, Plus, Search, X } from 'lucide-react'
import { WindowControls } from './WindowControls'
import { Choice } from './Choice'
import { classify } from './classify'
import {isTauri} from '@tauri-apps/api/core'
import {QuickWindow,useQuick} from './QuickWindow'
import {QuickSettings} from './QuickSettings'
import { prepareSavedLink } from './siteIcons'
import { createItem, readLibrary, updateItem, updateCollection, writeLibrary, type Item } from './library'
import { Sidebar, filters, matchesType } from './Sidebar'
import { folderZip, droppedFiles, FolderImportError } from './folderZip'
import { Board, type Layout } from './Board'
import { Viewer } from './Viewer'
import { useSearchFilters } from './SearchFilters'
import { useAppearance } from './useAppearance'
import './style.css'

function preference<T>(key: string, fallback: T) {
  try { return JSON.parse(localStorage.getItem('stash.' + key) ?? 'null') ?? fallback }
  catch { return fallback }
}

function animate(update: () => void, origin?: HTMLElement) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()
    return
  }
  const rect = origin?.getBoundingClientRect()
  if (rect) document.documentElement.classList.add('theme-change')
  const transition = document.startViewTransition(() => flushSync(update))
  if (rect) {
    const center = (rect.x + rect.width/2) + 'px ' + (rect.y + rect.height/2) + 'px'
    transition.ready.then(() => document.documentElement.animate({
      clipPath: ['circle(0 at '+center+')','circle(150vmax at '+center+')']
    }, { duration: 490, easing: 'ease-out', pseudoElement: '::view-transition-new(root)' })).catch(() => {})
    transition.finished.finally(() => document.documentElement.classList.remove('theme-change'))
  }
  return transition.updateCallbackDone
}

function App() {
  const [items,setItems] = useState<Item[]>([])
  const [collections,setCollections] = useState<string[]>(() => preference('folders',[]))
  const [layout,setLayout] = useState<Layout>(() => preference('layout','regular'))
  const [night,setNight] = useState<boolean>(() => preference('night',false))
  const [collapsed,setCollapsed] = useState<boolean>(() => preference('collapsed',false))
  const [en,setEn] = useState<boolean>(() => preference('en',false))
  const [filter,setFilter] = useState('all')
  const [query,setQuery] = useState('')
  const [order,setOrder] = useState<string[]>(() => preference('order',[]))
  const [sort,setSort] = useState<'manual'|'new'|'old'>(() => preference('sort','new'))
  const advanced = useSearchFilters(items,en,collections)
  const [drag,setDrag] = useState(false)
  const [selected,setSelected] = useState('')
  const [draft,setDraft] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const appearance = useAppearance(en,night,setNight,setError)
  const bg = appearance.background
  const [notice,setNotice] = useState<{text:string,undo?:Item}>()
  const timer = useRef(0)
  const add = useRef<HTMLDialogElement>(null)
  const settings = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const directory = useRef<HTMLInputElement>(null)
  const [packing,setPacking] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const current = items.find(item => item.id === selected)
  const t = (ru:string,english:string) => en ? english : ru
  const collection = filter.startsWith('collection:') ? filter.slice(11) : undefined
  const label = collection ?? filters[filter as keyof typeof filters][en ? 2 : 1]

  useEffect(() => {
    readLibrary().then(entries => {
      setItems(list => [...list,...entries.filter(entry => !list.some(i => i.id === entry.id))])
      setCollections(names => [...new Set([...names,...entries.flatMap(i => i.collection ? [i.collection] : [])])])
    }).catch(() => setError('Не удалось открыть библиотеку / Library unavailable'))
  }, [])

  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'ru'
    try {
      for (const [key,value] of Object.entries({folders:collections,layout,night,en,order,sort,collapsed})) {
        localStorage.setItem('stash.' + key,JSON.stringify(value))
      }
    } catch { setError(t('Не удалось сохранить настройки','Could not save preferences')) }
  }, [collections,layout,night,en,order,sort,collapsed])

  function notify(text:string,undo?:Item) {
    window.clearTimeout(timer.current)
    setNotice({text,undo})
    timer.current = window.setTimeout(() => setNotice(undefined),4500)
  }

  function navigate(key:string) {
    advanced.reset()
    setFilter(key)
    setQuery('')
    main.current?.scrollTo(0,0)
  }

  const quick=useQuick({
    en,night,items,background:appearance.quick,preview:appearance.quickPreview,report:setError,
    add:entries=>setItems(list=>[...entries,...list.filter(item=>!entries.some(e=>e.id===item.id))]),
    library:id=>{
      settings.current?.close()
      if(document.querySelector('dialog[open]'))return
      navigate('all')
      setSelected(id??'')
    },
    settings:()=>{if(!document.querySelector('dialog[open]'))settings.current?.showModal()}
  })

  async function change(item:Item,patch:Partial<Item>,erase=false) {
    try {
      const updated = await updateItem(item.id,patch,erase)
      if(!erase && patch.text!==undefined && !updated.snapshot)prepareSavedLink(updated)
      setError('')
      if (patch.trashed || erase) setSelected('')
      const apply = () => setItems(list => erase ? list.filter(i => i.id !== item.id) :
        list.map(i => i.id === item.id ? updated : i))
      if ('collection' in patch) await animate(apply)
      else if (patch.trashed !== undefined || patch.pinned !== undefined || erase) animate(apply)
      else apply()
      if (patch.trashed) notify(t('В корзине','Moved to trash'),updated)
      if (erase) await appearance.remove('item',item.id)
      return true
    } catch {
      setError(t('Не удалось записать изменения','Could not save changes'))
      return false
    }
  }

  function edit(item:Item,text:string) {
    const changed=text.trim()!==item.text.trim()
    return change(item,{text,...classify(text),...(changed?{snapshot:undefined}:{})})
  }

  async function manageCollection(name:string,next:string | null) {
    await updateCollection(name,next)
    setItems(list => list.map(item => item.collection === name ?
      {...item,collection:next ?? undefined} : item))
    setCollections(list => list.flatMap(folder => folder !== name ? [folder] : next ? [next] : []))
    advanced.reset()
    if (collection === name) setFilter(next ? 'collection:' + next : 'all')
    await appearance.remove('folder',name,next)
    return true
  }

  function remove(item:Item) {
    if (!item.trashed) return change(item,{trashed:true})
    if (confirm(t('Удалить навсегда? ','Delete permanently? ') + item.title)) return change(item,{},true)
  }

  async function save(values:(File|string)[]) {
    const entries = values.filter(v => typeof v !== 'string' || v.trim())
      .map(value => ({...createItem(value),collection,favorite:filter === 'favorite'}))
    if (!entries.length) return
    setBusy(true)
    try {
      await writeLibrary(entries)
      entries.forEach(prepareSavedLink)
      setError('')
      if (add.current?.open) {
        add.current.close()
        setDraft('')
      }
      animate(() => {
        setItems(list => [...entries,...list])
        navigate((collection || filter === 'favorite') ? filter : 'all')
        if (sort === 'old') setSort('new')
      })
      notify(t('Сохранено','Saved') + ' · ' + entries.length)
    } catch {
      setError(t('Ошибка сохранения. Проверьте свободное место и повторите.','Save failed. Check available storage and retry.'))
    } finally { setBusy(false) }
  }

  function receive(data:DataTransfer) {
    const files = Array.from(data.files)
    void save(files.length ? files : [data.getData('text/plain') || data.getData('text/uri-list')])
  }

  async function importFiles(files:Promise<File[]>) {
    setPacking(true)
    setBusy(true)
    setError('')
    try {
      const result = await files
      if (!result.length) throw Error('empty')
      await save(result)
    } catch (reason) {
      setError(reason instanceof FolderImportError ? t(reason.message,reason.englishMessage) : t('Не удалось прочитать папку. Проверьте размер и доступ к файлам и повторите.',
        'Could not read folder. Check its size and file permissions and retry.'))
    } finally { setBusy(false); setPacking(false) }
  }

  useEffect(() => {
    function paste(event:ClipboardEvent) {
      if (!event.clipboardData || document.querySelector('dialog[open]')) return
      if (event.target instanceof HTMLInputElement && !event.clipboardData.files.length) return
      event.preventDefault()
      receive(event.clipboardData)
    }
    function key(event:KeyboardEvent) {
      if (document.querySelector('dialog[open]') || !event.ctrlKey) return
      if (event.code === 'KeyK') { event.preventDefault(); search.current?.focus() }
      if (event.code === 'KeyN') { event.preventDefault(); add.current?.showModal() }
    }
    window.addEventListener('paste',paste)
    window.addEventListener('keydown',key)
    return () => {
      window.removeEventListener('paste',paste)
      window.removeEventListener('keydown',key)
    }
  },[filter,en,sort])

  const term = query.trim().toLowerCase()
  const ranks = new Map(order.map((id,index) => [id,index]))
  const sorted = [...items]
  if (sort === 'old') sorted.reverse()
  if (sort === 'manual') sorted.sort((a,b) => (ranks.get(a.id) ?? -1) - (ranks.get(b.id) ?? -1))
  const display = filter === 'trash' ? sorted : [...sorted].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned))
  const visible = display.filter(item => {
    if (Boolean(item.trashed) !== (filter === 'trash')) return false
    if (collection && item.collection !== collection) return false
    if (filter === 'favorite' && !item.favorite) return false
    if (!collection && !['favorite','all','trash'].includes(filter) &&
        (item.collection || !matchesType(item,filter))) return false
    return advanced.matches(item) && (!term || [item.title,item.detail,item.text,item.collection].some(s => s?.toLowerCase().includes(term)))
  })
  function reorder(item:Item,index:number) {
    if(!visible[index] || !!visible[index].pinned !== !!item.pinned) return
    const ids = sorted.map(entry => entry.id)
    const destination = ids.indexOf(visible[index].id)
    ids.splice(ids.indexOf(item.id),1)
    ids.splice(destination,0,item.id)
    setOrder(ids)
    setSort('manual')
  }
  const searching = Boolean(term || advanced.active)
  const sizes = [
    ['compact',Grid3X3,t('Компактные','Compact')],
    ['regular',LayoutGrid,t('Обычные','Regular')],
    ['large',Grid2X2,t('Крупные','Large')]
  ] as const
  const close = t('Закрыть','Close')
  const toggleTitle = collapsed ? t('Показать боковую панель','Show sidebar') : t('Скрыть боковую панель','Hide sidebar')
  return <div className={'app' + (appearance.night ? ' night' : '') + (bg.glass ? ' glass' : '') + (bg.url ? ' wallpaper' : '')}
    style={{'--glass':bg.glass ? bg.opacity / 100 : 0} as CSSProperties}
    onContextMenu={event => {
      if (!(event.target as Element).closest('input,textarea,[contenteditable],pre,video,audio')) event.preventDefault()
    }}
    onDragOver={event => {
      event.preventDefault()
      if (!event.dataTransfer.types.includes('application/x-stash') && !document.querySelector('dialog[open]')) setDrag(true)
    }}
    onDragLeave={event => {if (!event.relatedTarget) setDrag(false)}}
    onDrop={event => {
      event.preventDefault()
      setDrag(false)
      if (document.querySelector('dialog[open]') || event.dataTransfer.types.includes('application/x-stash')) return
      if (event.dataTransfer.types.includes('Files')) void importFiles(droppedFiles(event.dataTransfer))
      else receive(event.dataTransfer)
    }}>
    {bg.url && <div className="wallpaper-layer" aria-hidden="true">
      <div style={{backgroundImage:'url("'+bg.url+'")',inset:-2*bg.blur,
        backgroundPosition:bg.x+'% '+bg.y+'%',transformOrigin:bg.x+'% '+bg.y+'%',transform:'scale('+bg.zoom/100+')',
        filter:'blur('+bg.blur+'px) saturate('+bg.sat+'%) brightness('+(100-bg.shade)+'%)'}}/>
    </div>}
    <WindowControls en={en}/>
    <Sidebar itemCovers={appearance.items} hidden={collapsed} items={items} filter={filter} collections={collections} en={en}
      onReorder={setCollections} typeCovers={appearance.typeCovers}
      onTypeCover={key=>appearance.open('item','type:'+key,filters[key as keyof typeof filters][en?2:1])}
      covers={appearance.folders} onCover={name => appearance.open('folder',name,name)}
      onManage={manageCollection}
      onSettings={() => settings.current?.showModal()}
      onFilter={key => animate(() => navigate(key))}
      onCreate={name => setCollections(list => [...list,name])}/>
    <main className="library" ref={main}>
      <header className="topbar" data-tauri-drag-region>
        <button className="toggle-sidebar" aria-controls="stash-sidebar" aria-expanded={!collapsed}
          title={toggleTitle} aria-label={toggleTitle} onClick={() => animate(() => setCollapsed(!collapsed))}>
          <PanelLeft size={19}/>
        </button>
        <div className="searchbox"><Search size={18}/><input type="search" ref={search} value={query}
          placeholder={t('Поиск по библиотеке','Search library')}
          onChange={event => {setQuery(event.target.value); main.current?.scrollTo(0,0)}}
          onKeyDown={event => {if(event.key === 'Escape'){setQuery('');event.currentTarget.blur()}}}/>{advanced.controls}</div>
        <button className="primary" onClick={() => add.current?.showModal()}><Plus size={18}/>{t('Добавить','Add')}</button>
      </header>
      <div className="heading">
        <h1>{label}</h1><sup>{visible.length}</sup>
        <div className="sort"><ArrowDownWideNarrow size={18}/>
          <Choice label={t('Сортировка','Sort')} value={sort}
            onChange={next => animate(() => setSort(next as typeof sort))}
            options={[
              ['new',t('Сначала новые','Newest first')],
              ['old',t('Сначала старые','Oldest first')],
              ['manual',t('Свой порядок','Custom order')]
            ]}/>
        </div>
        <div className="sizes">{sizes.map(([size,Icon,title]) =>
          <button key={size} title={title} aria-pressed={size === layout} onClick={() => animate(() => setLayout(size))}>
            <Icon size={17}/>
          </button>)}</div>
      </div>
      {error && <p role="alert">{error}</p>}
      {visible.length ? <Board items={visible} collections={collections} en={en} layout={layout} change={change} remove={remove}
        covers={appearance.items} onCover={item => appearance.open('item',item.id,item.title)}
        reorder={reorder} move={async (item,name) => {
          if (item.collection === name) return true
          if (!await change(item,{collection:name})) return false
          notify(name ? t('В коллекции «','In collection “') + name + t('»','”') : t('Убрано из коллекции','Removed from collection'))
          return true
        }}
        edit={edit} open={item => setSelected(item.id)}/> :
        <section className="empty">
          <FolderOpen size={64} strokeWidth={1.2}/>
          <h2>{searching ? t('Ничего не найдено','No results') : filter === 'all' ?
            t('Что сохраним?','What would you like to save?') : t('Пока пусто','Nothing here yet')}</h2>
          {searching ? <button onClick={() => {setQuery('');advanced.reset()}}>{t('Очистить поиск','Clear search')}</button> :
            filter !== 'trash' && <button onClick={() => picker.current?.click()}>
              {t('Выберите файлы, перетащите их сюда или вставьте из буфера','Choose files, drop them here or paste from clipboard')}
            </button>}
        </section>}
    </main>
    <input ref={picker} type="file" hidden multiple onChange={event => {
      void save(Array.from(event.target.files ?? []))
      event.target.value = ''
    }}/>
    <input ref={directory} type="file" hidden multiple {...{webkitdirectory:''}} onChange={event => {
      const files = Array.from(event.target.files ?? [])
      event.target.value = ''
      if (files.length) void importFiles(folderZip(files).then(folder=>[folder]))
    }}/>
    {current && <Viewer item={current} en={en} onClose={() => setSelected('')}
      onDelete={() => remove(current)} onText={text => edit(current,text)}/>}
    <dialog className="panel" ref={add} onCancel={e => {if (busy) e.preventDefault()}}>
      <div><h2>{t('Новый материал','New item')}</h2>
        <button title={close} disabled={busy} onClick={() => add.current?.close()}><X/></button></div>
      <textarea autoFocus disabled={busy} value={draft} placeholder={t('Вставьте текст, ссылку, код или цвет','Paste text, link, code or color')}
        onChange={event => setDraft(event.target.value)}
        onPaste={event => {
          if (event.clipboardData.files.length && !draft) {event.preventDefault(); receive(event.clipboardData)}
        }}
        onKeyDown={event => {if(event.ctrlKey && event.key === 'Enter') void save([draft])}}/>
      {error && <p role="alert">{error}</p>}
      {packing && <p role="status">{t('Подготовка файлов…','Preparing files…')}</p>}
      <div className="add-buttons"><button disabled={busy || Boolean(draft)} onClick={() => picker.current?.click()}><Paperclip size={17}/>{t('Файлы','Files')}</button>
        <button disabled={busy || Boolean(draft)} onClick={() => directory.current?.click()}><FolderOpen size={17}/>{t('Папка в ZIP','Folder as ZIP')}</button>
        <button disabled={busy || !draft.trim()} className="primary" onClick={() => save([draft])}>{t('Сохранить','Save')}</button></div>
    </dialog>
    <dialog className="panel prefs" ref={settings} onClick={event => {
      if (event.target !== event.currentTarget) return
      const r = event.currentTarget.getBoundingClientRect()
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.currentTarget.close()
    }}>
      <div><h2>{t('Настройки','Settings')}</h2><button title={close} onClick={() => settings.current?.close()}><X/></button></div>
      <div className="language">{t('Язык','Language')}
        <Choice label={t('Язык','Language')} value={en ? 'en':'ru'} onChange={value => setEn(value === 'en')}
          options={[['ru','Русский'],['en','English']]}/>
      </div>
      <label>{t('Тёмная тема','Dark theme')}<button role="switch" aria-checked={night} className="sky"
        onClick={event => animate(() => setNight(!night),event.currentTarget)}/></label>
      <button className="appearance-entry" onClick={() => {
        settings.current?.close()
        appearance.open('background','board',t('Оформление Folder','Folder appearance'))
      }}>{t('Оформление Folder','Folder appearance')}<ChevronRight size={16}/></button>
      <QuickSettings en={en} onLaunch={()=>{settings.current?.close();quick.launch()}}
        onAppearance={()=>{
          settings.current?.close()
          appearance.open('background','quick',t('Оформление Quick','Quick appearance'))
        }}/>
      <DownloadSettings en={en}/>
    </dialog>
    {quick.view}
    {appearance.editor}
    <DownloadStatus/>
    {packing && !add.current?.open && <output>{t('Подготовка файлов…','Preparing files…')}</output>}
    {drag && <div className="drop"><FolderOpen size={64}/>{t('Отпустите, чтобы сохранить','Release to save')}</div>}
    {notice && <output>{notice.text}{notice.undo && <button onClick={() => {
      if (notice.undo) void change(notice.undo,{trashed:false})
      setNotice(undefined)
    }}>{t('Отменить','Undo')}</button>}</output>}
  </div>
}

const quickWindow=isTauri() && new URLSearchParams(location.search).has('quick')
createRoot(document.getElementById('root')!).render(quickWindow?<QuickWindow/>:<App/>)



