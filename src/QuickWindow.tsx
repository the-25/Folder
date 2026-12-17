import {useEffect, useLayoutEffect, useState, useRef, useEffectEvent, useMemo} from 'react'
import {invoke,isTauri} from '@tauri-apps/api/core'
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow'
import {Quick} from './Quick'
import {createItem,writeLibrary,type Item} from './library'
import {defaults,release,withUrl,type Appearance} from './appearance'
import {prepareSavedLink} from './siteIcons'

type State={en:boolean,night:boolean,background:Appearance,recent:boolean,items:Item[]}
type Message={type:'ready'}|{type:'state',state:State}|{type:'added',items:Item[]}|{type:'library',id?:string}|{type:'settings'}
const channelName='stash-quick-v1'
const native=isTauri()

function preference(key:string,fallback:boolean) {
  try {return JSON.parse(localStorage.getItem('stash.'+key)??'null')??fallback} catch {return fallback}
}

async function store(values:(File|string)[]) {
  const entries=values.map(createItem)
  await writeLibrary(entries)
  return entries
}

function animateOpening(panel:HTMLElement){
  panel.getAnimations().forEach(animation=>animation.cancel())
  if(matchMedia('(prefers-reduced-motion: no-preference)').matches){
    panel.animate([{opacity:0,transform:'translateY(5px) scale(.98)'},{opacity:1,transform:'none'}],
      {duration:240,easing:'cubic-bezier(.2,.8,.2,1)'})
  }
}

export function QuickWindow(){
  const root=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const listener=getCurrentWebviewWindow().listen('quick-opening',()=>{
      const panel=root.current
      if(!panel)return
      panel.querySelector('textarea')?.focus({preventScroll:true})
      animateOpening(panel)
    })
    return ()=>{void listener.then(stop=>stop())}
  },[])
  const bus=useRef<BroadcastChannel|null>(null)
  const [state,setState]=useState<State>({en:preference('en',false),night:preference('night',false),background:defaults,recent:true,items:[]})
  useEffect(()=>{
    const channel=new BroadcastChannel(channelName)
    bus.current=channel
    channel.onmessage=({data}:MessageEvent<Message>)=>{
      if(data.type==='state'){
        const value=data.state
        setState({...value,background:withUrl(value.background)})
        document.documentElement.lang=value.en?'en':'ru'
      }
    }
    channel.postMessage({type:'ready'})
    return ()=>channel.close()
  },[])
  useEffect(()=>()=>release(state.background),[state.background])
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const height=Math.ceil(entry.contentRect.height)
      if(height>0)void invoke('quick_resize',{height})
    })
    observer.observe(root.current!)
    return ()=>observer.disconnect()
  },[])
  function hide(message?:Message){
    if(message)bus.current?.postMessage(message)
    void invoke('quick_hide',{library:Boolean(message)})
  }
  return <div ref={root} className="quick-root">
    <Quick {...state} onSave={async values=>{
      const items=await store(values)
      bus.current?.postMessage({type:'added',items})
    }} onSettings={()=>hide({type:'settings'})} onLibrary={id=>hide({type:'library',id})} onClose={()=>hide()}/>
  </div>
}

type Options={items:Item[],en:boolean,night:boolean,background:Appearance,preview?:Appearance,
  add:(items:Item[])=>void,library:(id?:string)=>void,settings:()=>void,report:(message:string)=>void}

export function useQuick(options:Options){
  const {en,night,items,background,preview}=options
  const [recent,setRecent]=useState(()=>preference('quickRecent',true))
  const [inline,setInline]=useState<boolean|null>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  const bus=useRef<BroadcastChannel|null>(null)
  const rows=useMemo(()=>recent?[...items].filter(i=>!i.trashed).sort((a,b)=>b.saved-a.saved).slice(0,4):[],[items,recent])
  const state={en,night:background.night??night,items:rows,recent,background}
  const sync=useEffectEvent(()=>bus.current?.postMessage({type:'state',state}))
  function added(entries:Item[]){
    options.add(entries)
    entries.forEach(prepareSavedLink)
  }
  const receive=useEffectEvent((data:Message)=>{
    if(data.type==='ready')sync()
    if(data.type==='added')added(data.items)
    if(data.type==='library')options.library(data.id)
    if(data.type==='settings')options.settings()
  })
  useEffect(()=>{
    const update=()=>setRecent(preference('quickRecent',true))
    window.addEventListener('quick-preferences',update)
    if(native){
      const channel=new BroadcastChannel(channelName)
      bus.current=channel
      channel.onmessage=({data})=>receive(data)
    }
    return ()=>{bus.current?.close();window.removeEventListener('quick-preferences',update)}
  },[])
  useEffect(()=>{sync()},[en,night,rows,background,recent])
  useLayoutEffect(()=>{
    if(inline && dialog.current){
      dialog.current.showModal()
      animateOpening(dialog.current)
    }
    else dialog.current?.close()
  },[inline])
  function launch(){
    if(!native){setInline(true);return}
    void invoke('quick_show').catch(()=>options.report(en?'Could not open Quick':'Не удалось открыть Quick'))
  }
  const close=()=>setInline(false)
  return {launch,view:<>
    {inline!==null && <dialog ref={dialog} className="quick-inline" onCancel={close}>
      <Quick {...state} active={inline} onSave={async values=>added(await store(values))}
        onLibrary={id=>{close();options.library(id)}} onSettings={()=>{close();options.settings()}} onClose={close}/>
    </dialog>}
    {preview && <div className="quick-preview" inert>
      <Quick {...state} preview night={preview.night??night} background={preview}
        onSave={async()=>{}} onLibrary={()=>{}} onSettings={()=>{}} onClose={()=>{}}/>
    </div>}
  </>}
}
