import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, Check, CodeXml, CornerDownLeft, FileText, Image, LayoutGrid, NotebookPen, Paperclip, Settings2, X } from 'lucide-react'
import { imageStyle, type Appearance } from './appearance'
import type { Item } from './library'
import './quick.css'

type Props = {
  preview?:boolean
  active?:boolean
  en:boolean, night:boolean, background:Appearance, recent:boolean, items:Item[]
  onSave:(values:(string|File)[])=>Promise<void>
  onLibrary:(id?:string)=>void, onClose:()=>void, onSettings:()=>void
}

function Picture({file}:{file:File}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    let active=true
    void createImageBitmap(file).then(img=>{
      const side=Math.min(img.width,img.height)
      const area=canvas.current
      if(active && area){
        area.getContext('2d')?.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,88,88)
        area.hidden=false
      }
      img.close()
    }).catch(()=>{})
    return ()=>{active=false}
  },[file])
  return <><Image size={18}/><canvas hidden width={88} height={88} ref={canvas}/></>
}

function Icon({item}:{item:Item}){
  const {kind,detail,text,file}=item
  const style=kind==='color'?{backgroundColor:text.trim()}:undefined
  return <span aria-hidden="true" className={'q-icon q-'+kind} style={style}>
    {kind==='image' && file ? <Picture file={file}/> :
      kind==='link' ? detail.slice(0,1).toUpperCase() :
      kind==='color' ? null :
      kind==='code' ? <CodeXml size={20}/> :
      kind==='note' ? <NotebookPen size={18}/> : <FileText size={19}/>}
  </span>
}

export function Quick({en,night,background,recent,items,onSave,onLibrary,onClose,onSettings,preview,active=true}:Props){
  const t=(ru:string,english:string)=>en?english:ru
  const [text,setText]=useState('')
  const [files,setFiles]=useState<File[]>([])
  const [status,setStatus]=useState<'idle'|'saving'|'saved'|'failed'>('idle')
  const [drag,setDrag]=useState(false)
  const input=useRef<HTMLTextAreaElement>(null)
  const picker=useRef<HTMLInputElement>(null)
  const lock=useRef(false)
  const closeAfterSave=useRef(false)
  const busy=status==='saving'
  const rows=useMemo(()=>recent?items.filter(i=>!i.trashed).sort((a,b)=>b.saved-a.saved).slice(0,4):[],[items,recent])
  const focus=()=>input.current?.focus({preventScroll:true})
  useEffect(()=>{
    if(preview || !active)return
    focus()
    window.addEventListener('focus',focus)
    return ()=>window.removeEventListener('focus',focus)
  },[active,preview])
  useEffect(()=>{
    if(preview || !active)return
    function escape(e:KeyboardEvent){
      if(e.key!=='Escape' || e.isComposing)return
      e.preventDefault()
      if(lock.current)closeAfterSave.current=true
      else onClose()
    }
    window.addEventListener('keydown',escape,true)
    return ()=>window.removeEventListener('keydown',escape,true)
  },[active,preview,onClose])
  useLayoutEffect(()=>{
    const area=input.current
    if(area){
      area.style.height='auto'
      area.style.height=Math.min(area.scrollHeight,108)+'px'
    }
  },[text])
  useEffect(()=>{
    if(status!=='saved')return
    const timer=window.setTimeout(()=>setStatus('idle'),1600)
    return ()=>window.clearTimeout(timer)
  },[status])
  async function save(values:(File|string)[]){
    if(lock.current || !values.length)return
    lock.current=true
    setStatus('saving')
    try{
      await onSave(values)
      setText('')
      setFiles([])
      setStatus('saved')
      if(closeAfterSave.current)onClose()
    }catch{
      setStatus('failed')
    }finally{
      lock.current=false
      closeAfterSave.current=false
      requestAnimationFrame(focus)
    }
  }
  function submit(){
    void save([...(text.trim()?[text]:[]),...files])
  }
  function attach(incoming:File[]){
    if(!incoming.length||lock.current)return
    setFiles([...files,...incoming])
    if(!text.trim()&&!files.length)void save(incoming)
    else setStatus('idle')
  }
  const {glass,opacity,blur,sat,shade}=background
  const theme={
    '--q-alpha':glass?1-opacity*.0055:1,
    '--q-blur':blur+'px'
  } as CSSProperties
  const labels={link:'',code:t('Код','Code'),image:t('Изображение','Image'),color:t('Цвет','Color'),note:t('Заметка','Note'),file:t('Файл','File')}
  const settings=t('Настройки','Settings'),close=t('Закрыть','Close'),attachTitle=t('Добавить файлы','Add files')
  const ready=!!text.trim()||!!files.length
  return <section className={'quick-panel'+(night?' q-night':'')+(glass?' q-glass':'')} style={theme}
    aria-label={t('Быстрое сохранение','Quick save')} data-drag={drag}
    onDragOver={e=>{e.preventDefault();if(!busy)setDrag(true)}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDrag(false)}}
    onDrop={e=>{
      e.preventDefault()
      setDrag(false)
      if(busy)return
      if(e.dataTransfer.files.length){attach(Array.from(e.dataTransfer.files));return}
      const value=e.dataTransfer.getData('text/plain')||e.dataTransfer.getData('text/uri-list')
      if(!value.trim())return
      if(ready){setText(text+(text?'\n':'')+value);setStatus('idle');focus()}
      else {setText(value);void save([value])}
    }}>
    {background.url&&<div className="q-wall" style={{...imageStyle(background),filter:'blur('+blur+'px) saturate('+sat+'%) brightness('+(100-shade)+'%)'}}/>}
    <div className="q-wash"/>
    <header className="q-top" data-tauri-drag-region>
      <button className="q-library" type="button" onClick={()=>onLibrary()}>
        <LayoutGrid size={16}/>{t('Вся библиотека','All items')}<ArrowUpRight size={15}/>
      </button>
      <button type="button" className="q-tool" aria-label={settings} title={settings} onClick={onSettings}><Settings2 size={18}/></button>
      <button type="button" className="q-tool" aria-label={close} title={close} onClick={onClose}><X size={19}/></button>
    </header>
    <div className="q-composer">
      <input type="file" hidden ref={picker} multiple onChange={e=>{attach(Array.from(e.target.files??[]));e.target.value=''}}/>
      <button type="button" className="q-tool" title={attachTitle} aria-label={attachTitle} disabled={busy} onClick={()=>picker.current?.click()}><Paperclip size={19}/></button>
      <textarea autoFocus={!preview} ref={input} value={text} readOnly={busy} rows={1} aria-label={t('Материал','Item')}
        placeholder={t('Вставить ссылку, текст или код…','Paste a link, text or code…')}
        onChange={e=>{setText(e.target.value);setStatus('idle')}}
        onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();attach(Array.from(e.clipboardData.files))}}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}/>
      <button className="q-save" type="button" aria-live="polite" onClick={submit} disabled={busy||!ready}>
        {busy?t('Сохраняем…','Saving…'):status==='saved'?<><Check size={16}/>{t('Сохранено','Saved')}</>:
          <>{status==='failed'?t('Повторить','Retry'):t('Сохранить','Save')}<CornerDownLeft size={15}/></>}
      </button>
    </div>
    {!!files.length&&<div className="q-attached"><span>{files[0].name}{files.length>1?' +'+(files.length-1):''}</span>
      <button type="button" disabled={busy} onClick={()=>{setFiles([]);setStatus('idle');focus()}} aria-label={t('Убрать файлы','Remove files')}><X size={15}/></button></div>}
    {status==='failed'&&<div role="alert" className="q-error">{t('Не удалось сохранить. Проверьте свободное место и повторите.','Could not save. Check available space and retry.')}</div>}
    {recent&&rows.length>0&&<section className="q-recent">
      <h2>{t('Недавно добавленные','Recently added')}</h2>
      {rows.map(item=><button type="button" key={item.id} className="q-row" onClick={()=>onLibrary(item.id)}>
        <Icon item={item}/>
        <span className="q-title">{item.title}</span>
        <span className="q-kind">{item.kind==='link'?item.detail:item.kind==='code'?item.detail||labels.code:labels[item.kind]}</span>
        <ArrowUpRight className="q-arrow" size={16}/>
      </button>)}
    </section>}
  </section>
}
