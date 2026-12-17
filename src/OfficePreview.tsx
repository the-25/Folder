import { useEffect, useState, type ReactNode } from 'react'
import { openArchive } from './docArchive'
import './office-preview.css'

type Archive = Awaited<ReturnType<typeof openArchive>>
type Preview = { pages: ReactNode[], limited: boolean, slides: boolean }

function elements(root: Document | Element, tag: string) {
  return Array.from(root.getElementsByTagNameNS('*', tag))
}

function attr(el: Element | undefined, name: string) {
  return el ? Array.from(el.attributes).find(a=>a.localName===name)?.value ?? '' : ''
}

// Resolve a reference inside the package only, never a URL in the document.
function relative(base: string, ref: string) {
  if (!ref || /^(?:[a-z]+:|\/\/)/i.test(ref)) return ''
  try {
    const path = new URL(ref, 'https://package.invalid/'+base)
    return path.origin==='https://package.invalid' ? decodeURIComponent(path.pathname.slice(1)) : ''
  } catch { return '' }
}

async function readOffice(archive: Archive, ext: string, signal: AbortSignal, urls: string[]): Promise<Preview> {
  const names = new Set(archive.names)
  let budget = 12_000_000
  let nodes = 16000
  let limited = false
  const pages: ReactNode[] = []
  const slides = ['pptx','ppsx','odp'].includes(ext)
  const images = new Map<string,string>()

  async function xml(path:string) {
    signal.throwIfAborted()
    const raw = await archive.text(path)
    signal.throwIfAborted()
    budget -= raw.length
    if (budget<0 || /<!ENTITY|<\?xml-stylesheet/i.test(raw)) throw Error('Invalid document')
    const doc = new DOMParser().parseFromString(raw,'application/xml')
    if (doc.getElementsByTagName('parsererror').length) throw Error('Invalid XML')
    return doc
  }

  async function image(path:string) {
    if (images.has(path)) return images.get(path)
    if (!names.has(path) || !/\.(png|jpe?g|webp)$/i.test(path)) return
    if(images.size>=20){limited=true;return}
    const data=await archive.bytes(path)
    signal.throwIfAborted()
    if(data.byteLength>5_000_000) { limited=true; return }
    const type = data[0]===137 && data[1]===80 ? 'image/png' :
      data[0]===255 && data[1]===216 ? 'image/jpeg' :
      data[0]===82 && data[8]===87 && data[9]===69 ? 'image/webp' : ''
    if(!type) return
    const url=URL.createObjectURL(new Blob([data.slice()],{type}))
    urls.push(url)
    images.set(path,url)
    return url
  }

  async function relations(path:string) {
    const refs=new Map<string,string>()
    const rels=path.replace(/([^/]+)$/, '_rels/$1.rels')
    if(names.has(rels)) {
      const doc=await xml(rels)
      for(const rel of elements(doc,'Relationship')) {
        if(attr(rel,'TargetMode')!=='External') refs.set(attr(rel,'Id'),relative(path,attr(rel,'Target')))
      }
    }
    return refs
  }

  // Only output a small set of known elements. No source markup, styles or links
  // are ever inserted into the webview.
  async function render(root:Element, path:string, refs=new Map<string,string>()) {
    const office = /^(word|ppt)\//.test(path)
    const pictures = new Map<Element,string>()
    for (const tag of ['blip','image','img','imagedata']) {
      for(const pic of elements(root,tag)) {
        if(pictures.size>=20) {limited=true; break}
        const ref=refs.get(attr(pic,'embed') || attr(pic,'id')) || relative(path,attr(pic,'href') || attr(pic,'src'))
        const src=await image(ref).catch(()=>undefined)
        if(src) pictures.set(pic,src)
      }
    }
    let visible=false
    function visit(el:Element, depth:number): ReactNode {
      if(--nodes<0 || depth>70) {limited=true; return null}
      const key=nodes
      const tag=el.localName
      if(pictures.has(el)) {
        visible=true
        return <img key={key} src={pictures.get(el)} alt="" loading="lazy"/>
      }
      if(['style','script','head','del','instrText','fallback','Fallback','notes','binary-data'].includes(tag)) return null
      if(tag==='br'||tag==='line-break'||tag==='cr') return <br key={key}/>
      if(tag==='tab') return '\t'
      if(tag==='s' && path==='content.xml') return ' '.repeat(Math.min(64,Number(attr(el,'c'))||1))
      if(office && tag==='t') {
        if(el.textContent?.trim()) visible=true
        return el.textContent
      }
      if(office && /Pr$/.test(tag)) return null
      const children:ReactNode[]=[]
      for(const child of el.childNodes) {
        if(nodes<=0) {limited=true; break}
        if(child instanceof Element) children.push(visit(child,depth+1))
        else if(!office && child.nodeType===3 && child.textContent?.trim()) {
          visible=true
          children.push(child.textContent)
        }
        else if(!office && child.textContent===' ') children.push(' ')
      }
      if(!children.length) return null
      if(tag==='p'||tag==='h'||/^h[1-6]$/.test(tag)){
        const style=attr(el.getElementsByTagNameNS('*','pStyle')[0],'val') || attr(el,'style-name')
        const heading=tag!=='p'|| /heading|title|заголовок/i.test(style)
        const list=el.getElementsByTagNameNS('*','numPr').length>0||el.parentElement?.localName==='list-item'
        return <div key={key} className={heading?'op-heading':list?'op-list':'op-paragraph'}>{children}</div>
      }
      if(office && tag==='r'){
        const props=el.getElementsByTagNameNS('*','rPr')[0]
        const has=(name:string)=>{
          const flag=props?.getElementsByTagNameNS('*',name)[0]
          return flag ? !/^(0|false|none)$/.test(attr(flag,'val')) : attr(props,name)==='1'
        }
        return <span key={key} style={{fontWeight:has('b')?700:undefined,fontStyle:has('i')?'italic':undefined,textDecoration:has('u')?'underline':undefined}}>{children}</span>
      }
      if(tag==='tbl'||tag==='table') return <div key={key} className="op-table">{children}</div>
      if(tag==='tr'||tag==='table-row') return <div key={key} className="op-row">{children}</div>
      if(['td','th','tc','table-cell'].includes(tag)) return <div key={key} className="op-cell">{children}</div>
      if(tag==='strong'||tag==='b') return <strong key={key}>{children}</strong>
      if(tag==='em'||tag==='i') return <em key={key}>{children}</em>
      return children
    }
    const content=visit(root,0)
    if(content && visible) pages.push(content)
    else limited=true
  }

  if(['pages','key','numbers'].includes(ext)){
    const path=archive.names.find(n=>/^preview\.(jpg|jpeg|png)$/i.test(n)) ||
      archive.names.find(n=>/^(QuickLook\/Thumbnail|preview-web|preview-micro)\.(png|jpg|jpeg)$/i.test(n))
    const src=path && await image(path)
    if(src) pages.push(<img src={src} alt=""/>)
    limited=true
  } else if(ext==='docx'||ext==='dotx'){
    const path='word/document.xml'
    const doc=await xml(path)
    await render(elements(doc,'body')[0],path,await relations(path))
  } else if(ext==='odt'||ext==='odp'){
    const doc=await xml('content.xml')
    const parts=elements(doc,slides?'page':'body')
    for(const part of parts) {
      if(nodes<=0||pages.length>=60) {limited=true;break}
      await render(part,'content.xml')
    }
  } else {
    let paths:string[]=[]
    if(slides){
      const file='ppt/presentation.xml'
      if(names.has(file)){
        const rels=await relations(file)
        const doc=await xml(file)
        paths=elements(doc,'sldId').map(s=>rels.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id') || s.getAttribute('r:id') || '') || '').filter(Boolean)
      }
      if(!paths.length) paths=archive.names.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
    } else {
      const container=await xml('META-INF/container.xml')
      const opf=attr(elements(container,'rootfile')[0],'full-path')
      const book=await xml(opf)
      const manifest=new Map(elements(book,'item').map(el=>[attr(el,'id'),relative(opf,attr(el,'href'))]))
      paths=elements(book,'itemref').map(el=>manifest.get(attr(el,'idref'))||'').filter(Boolean)
    }
    for(const path of paths.slice(0,60)){
      if(nodes<=0||budget<=0){limited=true;break}
      try{
        const doc=await xml(path)
        await render(slides?doc.documentElement:elements(doc,'body')[0],path,slides?await relations(path):undefined)
      }catch{signal.throwIfAborted();limited=true}
    }
    if(paths.length>60) limited=true
  }
  if(!pages.length) throw Error('No content')
  return {pages,limited,slides}
}

export function OfficePreview({file,en}:{file:File,en:boolean}){
  const [data,setData]=useState<Preview|null>()
  useEffect(()=>{
    const controller=new AbortController()
    const urls:string[]=[]
    setData(undefined)
    void openArchive(file).then(archive=>readOffice(archive,file.name.split('.').pop()!.toLowerCase(),controller.signal,urls))
      .catch(()=>null).then(value=>{if(!controller.signal.aborted)setData(value)})
    return ()=>{controller.abort();urls.forEach(url=>URL.revokeObjectURL(url))}
  },[file])
  if(data===undefined)return <span role="status">{en?'Preparing preview…':'Готовим предпросмотр…'}</span>
  if(!data)return <div className="sv-file" role="status">{en?'No readable preview. Download the original to open it in its app.':'Не удалось прочитать документ. Скачайте оригинал для просмотра в его приложении.'}</div>
  return <div className={'office-preview'+(data.slides?' op-slides':'')} tabIndex={0} role="region" aria-label={file.name}>
    {data.pages.map((page,i)=><section key={i} className="op-sheet">
      {data.slides&&<div className="op-index">{i+1} / {data.pages.length}</div>}{page}
    </section>)}
    {data.limited&&<div className="op-limit">{en?'Partial preview · Download the original for the full document':'Показана часть документа. Полная версия доступна в оригинале.'}</div>}
  </div>
}
