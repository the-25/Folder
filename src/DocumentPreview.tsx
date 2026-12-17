import {useEffect,useState} from 'react'
import {CodeView} from './CodeView'
import {OfficePreview} from './OfficePreview'
import {SheetPreview} from './SheetPreview'
import {LegacyPreview} from './LegacyPreview'

const code=new Map(Object.entries({
  js:'JavaScript',ts:'TypeScript',tsx:'TypeScript',jsx:'JavaScript',py:'Python',rs:'Rust',html:'HTML',
  xml:'XML',json:'JSON',css:'CSS',c:'C',cpp:'C++',cs:'C#',java:'Java',go:'Go',sql:'SQL',sh:'Shell',yaml:'YAML',yml:'YAML'
}))

function TextPreview({file,en,language}:{file:File,en:boolean,language?:string}){
  const [text,setText]=useState<string|null>()
  const limit=1024*1024
  useEffect(()=>{
    let active=true
    void file.slice(0,limit).arrayBuffer().then(bytes=>{
      if(!active)return
      const prefix=new Uint8Array(bytes,0,Math.min(bytes.byteLength,2))
      const encoding=prefix[0]===255 && prefix[1]===254?'utf-16le':prefix[0]===254 && prefix[1]===255?'utf-16be':'utf-8'
      try{setText(new TextDecoder(encoding,{fatal:true}).decode(bytes,{stream:file.size>limit}))}
      catch{setText(new TextDecoder('windows-1251').decode(bytes))}
    }).catch(()=>{if(active)setText(null)})
    return ()=>{active=false}
  },[file])
  if(text===undefined)return <span role="status">{en?'Loading…':'Загрузка…'}</span>
  if(text===null)return <span role="alert">{en?'Could not read file':'Не удалось прочитать файл'}</span>
  const value=text+(file.size>limit?(en?'\n… Preview limited to 1 MiB':'\n… Показан первый МиБ'):'')
  return language ? <CodeView text={value} en={en} language={language}/> :
    <div className="sv-text" tabIndex={0}><pre>{value}</pre></div>
}

export function documentPreview(file:File,en:boolean){
  const ext=file.name.split('.').pop()!.toLowerCase()
  if(['docx','dotx','odt','pptx','ppsx','odp','epub','pages','numbers','key'].includes(ext))return <OfficePreview file={file} en={en}/>
  if(['xlsx','xlsm','xls','ods','csv','tsv'].includes(ext))return <SheetPreview file={file} en={en}/>
  if(['doc','ppt','rtf'].includes(ext))return <LegacyPreview file={file} en={en}/>
  if(code.has(ext)||file.type.startsWith('text/')||['txt','md','log'].includes(ext))return <TextPreview file={file} en={en} language={code.get(ext)}/>
}
