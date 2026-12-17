import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Copy, Minus, Square, X } from 'lucide-react'

const appWindow = isTauri() ? getCurrentWindow() : null

export function WindowControls({en}:{en:boolean}) {
  const [maximized,setMaximized] = useState(false)
  useEffect(() => {
    if (!appWindow) return
    const update = () => appWindow.isMaximized().then(setMaximized)
    update()
    window.addEventListener('resize',update)
    return () => window.removeEventListener('resize',update)
  },[])
  if (!appWindow) return null
  const maximize = maximized ? (en ? 'Restore' : 'Восстановить') : (en ? 'Maximize' : 'Развернуть')
  return <div className="window-strip" data-tauri-drag-region>
    <button title={en ? 'Minimize' : 'Свернуть'} onClick={() => appWindow.minimize()}><Minus/></button>
    <button title={maximize} onClick={() => appWindow.toggleMaximize()}>{maximized ? <Copy/> : <Square/>}</button>
    <button title={en ? 'Close' : 'Закрыть'} onClick={() => appWindow.close()}><X/></button>
  </div>
}
