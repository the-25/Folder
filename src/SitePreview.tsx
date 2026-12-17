import { isTauri } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { SiteCover } from './SiteCover'
import { openSitePreview, useCachedSitePreview } from './siteIcons'

export function SitePreview({link,en,snapshot}:{link:URL,en:boolean,snapshot?:string}) {
  const host=link.hostname
  const page=useCachedSitePreview(host)
  const [loading,setLoading]=useState(!snapshot && isTauri())
  const [broken,setBroken]=useState<string>()
  const [attempt,retry]=useState(0)
  const [ratio,setRatio]=useState(1.91)
  useEffect(()=>{
    if (snapshot || !isTauri()) return
    const controller=new AbortController()
    setLoading(true)
    void openSitePreview(host,controller.signal,attempt>0).finally(()=>{
      if(!controller.signal.aborted)setLoading(false)
    })
    return ()=>controller.abort()
  },[host,attempt,snapshot])
  const art=snapshot ?? page?.art
  const showArt=art && art!==broken
  const label=en?'Retry preview':'Повторить загрузку'
  return <section className="site-preview" aria-busy={loading} aria-label={page?.title || host}
    style={{aspectRatio:ratio,width:'min(938px, 91vw, calc((90vh - 142px) * '+ratio+'))'}}>
    <div className="site-hero" style={{backgroundColor:page?.color}}>
      {showArt ? <img src={art} style={snapshot?{objectFit:'contain'}:undefined} alt={page?.title || host} onLoad={({currentTarget:img})=>{
        setRatio(Math.max(.75, Math.min(2.5,img.naturalWidth/img.naturalHeight)))
      }} onError={()=>{
        setBroken(art)
        if (!attempt) retry(1)
      }}/> : snapshot ? <span>{en?'Unreadable snapshot':'Не удалось прочитать снимок'}</span> : <SiteCover domain={host} theme={page?.color}/>}
    </div>
    {!showArt && loading && <span className="site-progress" role="status" aria-label={en?'Loading preview':'Загружаем превью'}/>}
    {!snapshot && !showArt && !loading && isTauri() && (!page || broken || page.incomplete) &&
      <button className="site-retry" title={label} aria-label={label}
        onClick={()=>{setBroken(undefined);retry(n=>n+1)}}><RefreshCw size={16}/></button>}
  </section>
}
