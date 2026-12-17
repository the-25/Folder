import {invoke,isTauri} from '@tauri-apps/api/core'
import {useEffect, useRef, useState} from 'react'
import {FolderOpen, RotateCcw} from 'lucide-react'
import './downloads.css'

const events = new EventTarget()
let queue = Promise.resolve()
const message = (text:string,progress?:number) =>
  events.dispatchEvent(new CustomEvent('status',{detail:{text,progress}}))

export function downloadFile(file:File,en:boolean) {
  queue=queue.then(async()=>{
    let started=false
    try {
      if (!isTauri()) {
        const link=document.createElement('a')
        link.href=URL.createObjectURL(file)
        link.download=file.name
        link.click()
        window.setTimeout(()=>URL.revokeObjectURL(link.href),60000)
        message((en?'Sent to browser · ':'Передано браузеру · ')+file.name)
        return
      }
      const label=(en?'Saving · ':'Сохранение · ')+file.name
      message(label,0)
      await invoke('start_download',{name:file.name,size:file.size})
      started=true
      const step=2*1024*1024
      for(let offset=0;offset<file.size;offset+=step) {
        const bytes=await file.slice(offset,offset+step).arrayBuffer()
        await invoke('download_chunk',new Uint8Array(bytes))
        message(label,Math.min(.99,(offset+bytes.byteLength)/file.size))
      }
      const path=await invoke<string>('end_download',{cancel:false})
      message((en?'Saved · ':'Сохранено · ')+path)
    } catch {
      if (started) await invoke('end_download',{cancel:true}).catch(()=>{})
      message(en?'Save failed. Check the download folder and free space.':'Не удалось сохранить. Проверьте папку загрузок и свободное место.')
    }
  })
  return queue
}

export function DownloadStatus() {
  const node=useRef<HTMLDivElement>(null)
  const [status,setStatus]=useState<{text:string,progress?:number}>()
  useEffect(()=>{
    let timer=0
    function update(event:Event) {
      const next=(event as CustomEvent).detail
      setStatus(next)
      window.clearTimeout(timer)
      if (next.progress===undefined) timer=window.setTimeout(()=>node.current?.hidePopover(),5500)
    }
    events.addEventListener('status',update)
    return ()=>{events.removeEventListener('status',update);window.clearTimeout(timer)}
  },[])
  useEffect(()=>{
    const el=node.current
    if (status && el && !el.matches(':popover-open')) el.showPopover()
  },[status])
  return <div ref={node} className="save-status" popover="manual" role="status">
    {status?.text}
    {status?.progress!==undefined && <progress value={status.progress} max={1}/>}
  </div>
}

export function DownloadSettings({en}:{en:boolean}) {
  const [path,setPath]=useState('')
  const [busy,setBusy]=useState(false)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    if(isTauri()) void invoke<string>('download_folder').then(setPath).catch(()=>setFailed(true))
  },[])
  if(!isTauri()) return null
  async function choose(reset:boolean) {
    setBusy(true);setFailed(false)
    try { setPath(await invoke<string>('choose_download_folder',{reset})) }
    catch { setFailed(true) }
    finally { setBusy(false) }
  }
  const reset=en?'Restore default folder':'Вернуть папку по умолчанию'
  return <section className="download-settings">
    <div>{en?'Downloads':'Папка загрузок'}
      <button disabled={busy} onClick={()=>choose(false)}><FolderOpen size={16}/>{en?'Change':'Выбрать'}</button>
      <button disabled={busy} aria-label={reset} title={reset} onClick={()=>choose(true)}><RotateCcw size={15}/></button>
    </div>
    <small title={path}>{path}</small>
    {failed && <p role="alert">{en?'Folder unavailable':'Не удалось выбрать папку'}</p>}
  </section>
}
