import {
  siLinear, siVk, siTelegram, siWikipedia, siYoutube, siGoogle, siGithub,
  siFigma, siPinterest, siSteam, siDiscord, siTwitch, siReddit, siNotion,
  siDribbble, siBehance, siSpotify, siInstagram, siTiktok, siX, siOpenai,
  siStackoverflow, siVercel, siGitlab, siWhatsapp, siFacebook, siCanva,
  siDropbox, siMedium, siCodepen, siApple, type SimpleIcon
} from 'simple-icons'

import { useState } from 'react'
import { useSiteIcon, siteTint } from './siteIcons'

// Local artwork remains available while the origin is unavailable.
const sites = new Map<string,SimpleIcon>([
  ['linear.app',siLinear], ['vk.ru',siVk], ['vk.com',siVk], ['t.me',siTelegram],
  ['telegram.org',siTelegram], ['wikipedia.org',siWikipedia], ['youtube.com',siYoutube],
  ['youtu.be',siYoutube], ['google.com',siGoogle], ['github.com',siGithub],
  ['figma.com',siFigma], ['pinterest.com',siPinterest], ['steampowered.com',siSteam],
  ['steamcommunity.com',siSteam], ['discord.com',siDiscord], ['twitch.tv',siTwitch],
  ['reddit.com',siReddit], ['notion.so',siNotion], ['dribbble.com',siDribbble],
  ['behance.net',siBehance], ['spotify.com',siSpotify], ['instagram.com',siInstagram],
  ['tiktok.com',siTiktok], ['x.com',siX], ['openai.com',siOpenai], ['chatgpt.com',siOpenai],
  ['stackoverflow.com',siStackoverflow], ['vercel.com',siVercel], ['gitlab.com',siGitlab],
  ['whatsapp.com',siWhatsapp], ['facebook.com',siFacebook], ['canva.com',siCanva],
  ['dropbox.com',siDropbox], ['medium.com',siMedium], ['codepen.io',siCodepen], ['apple.com',siApple]
])

export function SiteCover({domain,theme}:{domain:string,theme?:string}) {
  const downloaded = useSiteIcon(domain)
  const [tint,setTint] = useState<{src:string,colors:ReturnType<typeof siteTint>}>()
  const host = domain.toLowerCase().replace(/^www\.|\.$/g,'')
  const icon = sites.get(host) ?? sites.get(host.split('.').slice(-2).join('.'))
  const colors = tint?.src===downloaded ? tint?.colors : undefined
  const fallback = icon===siLinear ? '#181818' : theme || (icon ? '#' + icon.hex : '#373737')
  const hex = fallback.slice(1).replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3')
  const [r,g,b] = [0,2,4].map(i=>parseInt(hex.slice(i,i+2),16))
  const color = .2126*r+.7152*g+.0722*b>145 ? '#111' : '#fff'
  return <div className="cc-cover site-art" style={{backgroundColor:colors?.background ?? fallback,color}} aria-hidden="true">
    {downloaded ? <img src={downloaded} alt="" style={{backgroundColor:colors?.plate}}
      onLoad={e=>setTint({src:downloaded,colors:siteTint(e.currentTarget)})}/> :
      icon ? <svg viewBox="0 0 24 24"><path fill="currentColor" d={icon.path}/></svg> :
      <b>{host.slice(0,1).toUpperCase()}</b>}
  </div>
}
