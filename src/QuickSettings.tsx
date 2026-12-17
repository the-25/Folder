import {useEffect, useRef, useState, type KeyboardEvent as ReactKeyEvent} from 'react'
import {invoke, isTauri} from '@tauri-apps/api/core'
import {ArrowUpRight, ChevronRight, Keyboard, RotateCcw, TriangleAlert, X} from 'lucide-react'
import {shortcutHint} from './shortcutHints'
import './quick-settings.css'

const defaultKey = 'Ctrl+Shift+Space'
const namedKeys = new Set([
  'Space','Enter','Backspace','Tab','Insert','Delete','Home','End','PageUp','PageDown',
  'ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Comma','Period','Slash','Semicolon',
  'Quote','BracketLeft','BracketRight','Backslash','Backquote','Minus','Equal'
])
const printed:Record<string,string> = {
  ArrowLeft:'←', ArrowRight:'→', ArrowUp:'↑', ArrowDown:'↓', Comma:',', Period:'.',
  Slash:'/', Semicolon:';', Quote:"'", BracketLeft:'[', BracketRight:']', Backslash:'\\',
  Backquote:String.fromCharCode(96), Minus:'−', Equal:'=', PageUp:'PgUp', PageDown:'PgDn'
}
const mac = /Mac/.test(navigator.platform)
function preference<T extends boolean|string>(key:string,fallback:T):T {
  try {
    const value=JSON.parse(localStorage.getItem(key) ?? 'null')
    return typeof value===typeof fallback ? value : fallback
  } catch {return fallback}
}

function combination(e:KeyboardEvent) {
  const key=e.code.replace(/^Key(?=[A-Z]$)|^Digit(?=[0-9]$)/,'')
  const fn=/^F(?:[1-9]|1\d|2[0-4])$/.test(key)
  if (!fn && !namedKeys.has(key) && !/^[A-Z0-9]$/.test(key)) return ''
  if (!e.ctrlKey && !e.altKey && !e.metaKey && !fn) return ''
  return [e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.metaKey&&'Win',key].filter(Boolean).join('+')
}

type Props = {en:boolean,onAppearance:()=>void,onLaunch:()=>void}

export function QuickSettings({en,onAppearance,onLaunch}:Props) {
  const t=(ru:string,english:string)=>en?english:ru
  const [shortcut,setShortcut]=useState<string>(()=>preference('stash.quickKey',defaultKey))
  const [recent,setRecent]=useState<boolean>(()=>preference('stash.quickRecent',true))
  const [recording,record]=useState(false)
  const [hint,setHint]=useState(false)
  const [failed,setFailed]=useState(false)
  const [status,setStatus]=useState('pending')
  const [attempt,retry]=useState(0)
  const queue=useRef(Promise.resolve())
  function persist(key:string,value:string|boolean) {
    try {
      localStorage.setItem(key,JSON.stringify(value))
      setFailed(false)
      window.dispatchEvent(new Event('quick-preferences'))
      return true
    } catch {setFailed(true);return false}
  }
  useEffect(()=>{
    let cancelled=false
    if(!isTauri()){setStatus('unsupported');return}
    setStatus('pending')
    queue.current=queue.current.then(async()=>{
      if(cancelled)return
      const result=await invoke<string>('quick_shortcut',{shortcut:recording?'':shortcut}).catch(()=>'error')
      if(!cancelled)setStatus(result)
    })
    return ()=>{cancelled=true}
  },[shortcut,recording,attempt])
  useEffect(()=>{
    if(!shortcut || recording || status==='ready' || status==='pending')return
    function local(e:KeyboardEvent) {
      if(e.defaultPrevented || e.repeat || e.isComposing || document.querySelector('dialog[open]'))return
      if(combination(e)!==shortcut)return
      e.preventDefault()
      e.stopPropagation()
      onLaunch()
    }
    window.addEventListener('keydown',local,true)
    return ()=>window.removeEventListener('keydown',local,true)
  },[recording,shortcut,status,onLaunch])
  function change(value:string) {
    record(false)
    if(persist('stash.quickKey',value))setShortcut(value)
    retry(n=>n+1)
  }
  function readKey(e:ReactKeyEvent<HTMLButtonElement>) {
    if(!recording)return
    if(e.key==='Tab' && !(e.ctrlKey || e.altKey || e.metaKey))return
    e.stopPropagation()
    e.preventDefault()
    if(e.repeat || e.nativeEvent.isComposing)return
    if(e.key==='Escape'){record(false);e.currentTarget.blur();return}
    if(['Control','Alt','Meta','Shift','AltGraph'].includes(e.key))return
    const value=combination(e.nativeEvent)
    if(!value){setHint(true);return}
    change(value)
    e.currentTarget.blur()
  }
  const warning = failed ? t('Не удалось сохранить настройку.','Could not save preference.') :
    recording ? (hint?t('Добавьте Ctrl, Alt или клавишу системы.','Add Ctrl, Alt or the system key.'):'') :
    !shortcut ? '' :
    status==='invalid' || status==='error' ? t('Не удалось назначить сочетание. Попробуйте другое.','Cannot register shortcut. Try another one.') :
    shortcutHint(shortcut,mac,en,status==='conflict')
  const reset=t('Вернуть Ctrl + Shift + Пробел','Reset to Ctrl + Shift + Space')
  const disable=t('Отключить сочетание','Disable shortcut')
  const label=t('Горячая клавиша','Keyboard shortcut')
  return <section className="quick-settings" aria-label="Quick">
    <div className="qs-top">
      <strong>Quick</strong>
      <button type="button" onClick={onLaunch}>{t('Открыть Quick','Open Quick')}<ArrowUpRight size={15}/></button>
    </div>
    <div className="qs-keys">
      <button type="button" className="qs-key" aria-label={label} title={label}
        aria-describedby="qs-status" data-warning={!!warning} aria-pressed={recording}
        onFocus={()=>{record(true);setHint(false)}} onClick={e=>{e.currentTarget.focus();record(true)}}
        onBlur={()=>record(false)} onKeyDown={readKey}>
        <Keyboard size={17}/>
        {recording ? t('Нажмите сочетание…','Press shortcut…') : !shortcut ? t('Не назначено','Unassigned') :
          shortcut.split('+').map(key=><kbd key={key}>{printed[key] ?? (key==='Space'?t('Пробел','Space'):mac&&key==='Win'?'⌘':key)}</kbd>)}
      </button>
      <button type="button" title={reset} aria-label={reset} onClick={()=>change(defaultKey)}><RotateCcw size={15}/></button>
      <button type="button" title={disable} aria-label={disable} disabled={!shortcut} onClick={()=>change('')}><X size={16}/></button>
    </div>
    <div id="qs-status" role="status">
      {warning && <small className="qs-warning"><TriangleAlert size={14}/>{warning}</small>}
      {status==='unsupported' && !recording && shortcut && <small>{t('Сочетание работает только в окне Folder.','Shortcut works only inside Folder.')}</small>}
    </div>
    <label>{t('Недавние сохранения','Recent saves')}
      <button type="button" role="switch" aria-checked={recent} onClick={()=>{
        if(persist('stash.quickRecent',!recent))setRecent(!recent)
      }}/>
    </label>
    <button type="button" className="qs-look" onClick={onAppearance}>{t('Оформление Quick','Quick appearance')}<ChevronRight size={16}/></button>
  </section>
}

