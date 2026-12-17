import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { ImagePlus, Moon, Sun, X } from 'lucide-react'
import { type Appearance, defaults, imageStyle, prepareImage } from './appearance'
import './appearance-editor.css'

type Props = {
  sidebar: boolean
  en: boolean
  night: boolean
  toggleNight: () => void
  title: string
  mode: 'background' | 'cover'
  value: Appearance
  onChange: (value: Appearance) => void
  onSave: () => void
  onCancel: () => void
  busy: boolean
  error: string
}

const clamp = (n: number, min = 0, max = 100) => Math.round(Math.min(max, Math.max(min, n)))

export function AppearanceEditor({sidebar, en, night, toggleNight, title, mode, value, onChange, onSave, onCancel, busy, error}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const source = useRef<HTMLImageElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const drag = useRef({x:0, y:0, left:0, top:0})
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [viewportRatio, setViewportRatio] = useState(() => innerWidth / Math.max(1, innerHeight))
  const bg = mode === 'background'
  const hasImage = Boolean(value.image)
  const locked = busy || loading
  const t = (ru: string, english: string) => en ? english : ru
  const update = (patch: Partial<Appearance>) => onChange({...value, ...patch})

  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])

  useEffect(() => {
    if (!bg) return
    const measure = () => setViewportRatio(innerWidth / Math.max(1, innerHeight))
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [bg])

  const zoom = useEffectEvent((event: WheelEvent) => {
    if (locked || !value.image || !event.deltaY) return
    event.preventDefault()
    update({zoom: clamp(value.zoom - Math.sign(event.deltaY) * 5, 100, 250)})
  })
  useEffect(() => {
    const el = preview.current
    if (!el) return
    // React's wheel listener is passive. Keep the panel still while zooming.
    const wheel = (event: WheelEvent) => zoom(event)
    el.addEventListener('wheel', wheel, {passive:false})
    return () => el.removeEventListener('wheel', wheel)
  }, [bg, hasImage])

  function select(image?: Appearance['image']) {
    setFailed(false)
    update({image, url:undefined, zoom:defaults.zoom, x:defaults.x, y:defaults.y})
  }

  async function upload(file: File) {
    setLoading(true)
    setFailed(false)
    try {
      const image = await prepareImage(file, bg)
      if (dialog.current?.open) select(image)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  function slider(label: string, key: 'blur'|'shade'|'opacity'|'sat'|'zoom'|'x'|'y'|'tint', max = 100, min = 0, unit = '%', caption = label) {
    return <label className="ae-range">{caption}<span>{value[key]}{unit}</span>
      <input aria-label={label} type="range" min={min} max={max} value={value[key]}
        disabled={key === 'opacity' ? !value.glass : !value.image}
        onChange={event => update({[key]:event.target.valueAsNumber})}/>
    </label>
  }

  const frame = <div className={bg ? 'ae-frame ae-frame-background' : 'ae-frame'}>
    <div className="ae-preview" title={value.image ? t('Перетащите фото или прокрутите для масштаба','Drag to move or scroll to zoom') : undefined}
      style={bg ? { aspectRatio: viewportRatio, width: `min(100%, ${108 * viewportRatio}px)` } : undefined}
      onPointerDown={event => {
        if (locked || !value.image || event.button !== 0 || !event.isPrimary) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = {left:event.clientX, top:event.clientY, x:value.x, y:value.y}
      }}
      onPointerMove={event => {
        const el = event.currentTarget
        const img = source.current
        if (locked || !el.hasPointerCapture(event.pointerId) || !img?.naturalWidth) return
        const {clientWidth:w, clientHeight:h} = el
        const scale = Math.max(w/img.naturalWidth, h/img.naturalHeight)*value.zoom/100
        const dx = scale*img.naturalWidth-w, dy = scale*img.naturalHeight-h
        const {left,top,x,y} = drag.current
        update({x:dx >= 1 ? clamp(x - (event.clientX-left)*100/dx) : x,
          y:dy >= 1 ? clamp(y - (event.clientY-top)*100/dy) : y})
      }} ref={preview}>
      {value.image ? <>
        <img hidden ref={source} src={value.image === 'mountain' ? '/mountain.jpg' : value.url} alt=""/>
        <div style={imageStyle(value)}/>
      </> : t('Автоматическая обложка','Automatic cover')}
    </div>
    <div className="ae-frame-controls">
      {slider(t('Масштаб','Zoom'),'zoom',250,100)}
      {slider(t('По горизонтали','Horizontal position'),'x',100,0,'%',bg ? t('Горизонталь','Horizontal') : undefined)}
      {slider(t('По вертикали','Vertical position'),'y',100,0,'%',bg ? t('Вертикаль','Vertical') : undefined)}
    </div>
  </div>

  return <dialog className="appearance-editor" ref={dialog} aria-labelledby="ae-title"
    onClick={event => {
      if (event.target !== event.currentTarget || busy) return
      const r = event.currentTarget.getBoundingClientRect()
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onCancel()
    }}
    onCancel={event => {event.preventDefault(); if (!busy) onCancel()}}>
    <header>
      <h2 id="ae-title">{bg ? title : t('Обложка','Cover')}</h2>
      <button aria-label={night ? t('Светлая тема','Light theme') : t('Тёмная тема','Dark theme')}
        disabled={locked} onClick={toggleNight}>{night ? <Sun/> : <Moon/>}</button>
      <button aria-label={t('Закрыть','Close')} disabled={busy} onClick={onCancel}><X/></button>
    </header>
    {!bg && <div className="ae-title" title={title}>{title}</div>}
    <fieldset disabled={locked}>
      <div className="ae-options">
        <button aria-pressed={!value.image} onClick={() => select()}>{bg ? t('Бумага','Paper') : t('Авто','Auto')}</button>
        <button className="ae-peak" aria-pressed={value.image === 'mountain'} onClick={() => select('mountain')}>{t('Горы','Peaks')}</button>
        <button aria-pressed={value.image instanceof Blob} onClick={() => picker.current?.click()}>
          <ImagePlus/>{t('Своё','Own')}
        </button>
        <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(file)
        }}/>
      </div>
      {bg ? <>
        {value.image && frame}
        <label className="ae-switch">{t('Стекло','Glass')}
          <input type="checkbox" role="switch" checked={value.glass} onChange={event => update({glass:event.target.checked})}/>
        </label>
        {slider(t('Размытие фона','Background blur'),'blur',32,0,' px')}
        {slider(t('Затемнение','Dimming'),'shade',85)}
        {slider(t('Прозрачность панелей','Panel transparency'),'opacity')}
        {slider(t('Насыщенность','Saturation'),'sat',200)}
      </> : <>
        {sidebar && <div className="ae-placement" role="group" aria-label={t('Область обложки','Cover area')}>
          <button aria-pressed={value.placement!=='row'} onClick={()=>update({placement:'icon'})}>{t('Значок','Icon')}</button>
          <button aria-pressed={value.placement==='row'} onClick={()=>update({placement:'row'})}>{t('Вся строка','Full row')}</button>
        </div>}
        {frame}
        <label className="ae-switch">{t('Цвет','Color')}
          <input type="color" disabled={!value.image} value={value.color}
            onChange={event => update({color:event.target.value, tint:value.tint || 35})}/>
        </label>
        {slider(t('Примесь цвета','Tint'),'tint')}
      </>}
    </fieldset>
    {(failed || error) && <div role="alert">{failed ? t('Не удалось открыть изображение. Выберите другой файл.','Could not open image. Choose another file.') : error}</div>}
    <footer>
      <button disabled={locked} onClick={() => {setFailed(false); onChange({...defaults})}}>{t('Сбросить','Reset')}</button>
      <button disabled={locked} onClick={onSave}>{loading ? t('Загрузка…','Loading…') : busy ? t('Сохранение…','Saving…') : t('Готово','Done')}</button>
    </footer>
  </dialog>
}
