import { useEffect, useState } from 'react'
import './legacy-preview.css'

type Preview = { pages: string[], partial: boolean }

export function LegacyPreview({file,en}:{file:File,en:boolean}) {
  const [result,setResult] = useState<Preview | null>()
  const tooLarge = file.size > 32 * 1024 * 1024
  useEffect(() => {
    if (tooLarge) return
    setResult(undefined)
    const worker = new Worker(new URL('./legacy.worker.ts',import.meta.url),{type:'module'})
    const close = () => { worker.terminate(); window.clearTimeout(timer) }
    const fail = () => { close(); setResult(null) }
    const timer = window.setTimeout(fail,6000)
    worker.onmessage = ({data}) => { close(); setResult(data) }
    worker.onerror = fail
    worker.postMessage(file)
    return close
  },[file,tooLarge])
  if (tooLarge || !result) return <div role="status" className="sv-file">
    {tooLarge ? (en?'Text preview is limited to files up to 32 MB.':'Текстовый просмотр доступен для файлов до 32 МБ.')
      : result === null ? (en?'No readable text. Download the original to open it.':'Не удалось прочитать текст. Скачайте оригинал для просмотра.')
      : (en?'Reading document…':'Читаем документ…')}
  </div>
  const slides = /\.ppt$/i.test(file.name)
  return <section tabIndex={0} aria-label={file.name} className="legacy-preview">
    {result.pages.map((page,i)=><article key={i}>
      <div>{slides ? (en?'Slide ':'Слайд ')+(i+1) : (en?'Text preview':'Текст документа')}</div>
      {page || (en?'No text on this slide':'На слайде нет текста')}
    </article>)}
    {result.partial && <p>{en?'Preview shortened. The original is complete.':'Показана часть текста. Оригинал сохранён целиком.'}</p>}
  </section>
}
