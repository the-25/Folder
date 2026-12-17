import { useEffect, useRef, useState } from 'react'
import type { SheetResult } from './sheet.worker'
import './sheet-preview.css'

export function SheetPreview({file,en}:{file:File,en:boolean}) {
  const worker = useRef<Worker | null>(null)
  const [result,setResult] = useState<SheetResult>()
  const [selected,select] = useState(0)
  const t = (ru:string,english:string) => en ? english : ru
  useEffect(() => {
    setResult(undefined)
    select(0)
    let instance:Worker
    try {
      instance = new Worker(new URL('./sheet.worker.ts', import.meta.url), {type:'module'})
    } catch {
      setResult({error:'invalid'})
      return
    }
    worker.current = instance
    const fail = () => {
      instance.terminate()
      setResult({error:'invalid'})
    }
    const timer = window.setTimeout(fail, 12000)
    instance.onmessage = ({data}:MessageEvent<SheetResult>) => {
      clearTimeout(timer)
      setResult(data)
    }
    instance.onerror = fail
    instance.postMessage(file)
    return () => {
      clearTimeout(timer)
      instance.terminate()
      worker.current = null
    }
  }, [file])

  if (!result) return <div role="status">{t('Загружаем таблицу…','Loading spreadsheet…')}</div>
  if ('error' in result) return <div className="sv-file" role="status">{result.error==='limit'
    ? t('Таблица слишком велика для просмотра','Spreadsheet too large to preview')
    : t('Не удалось прочитать таблицу. Откройте оригинал.','Could not read this spreadsheet. Open the original file.')}</div>
  const {names,columns,rows,firstRow,index,limited} = result
  const name = names[index]
  return <section className="sheet-preview" aria-label={file.name}>
    <div className="sheet-grid" key={index} role="region" aria-label={name} tabIndex={0}>
      {!rows.length || !columns.length ? <div className="sv-file">{t('Пустой лист','Empty sheet')}</div> :
        <table aria-label={name}>
          <thead><tr><th/>{columns.map(column=><th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{rows.map((row,r)=><tr key={r}>
            <th scope="row">{r+firstRow}</th>
            {columns.map((_,c)=><td key={c} dir="auto">{row[c]}</td>)}
          </tr>)}</tbody>
        </table>}
    </div>
    <div className="sheet-footer">
      <div role="group" aria-label={t('Листы','Sheets')}>
        {names.map((sheet,i)=><button key={i} aria-pressed={i===selected} title={sheet}
          onClick={e=>{
            select(i)
            worker.current?.postMessage(i)
            e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'})
          }}>{sheet}</button>)}
      </div>
      {limited && <small role="status">{t('Показана часть таблицы','Partial preview')}</small>}
    </div>
  </section>
}
