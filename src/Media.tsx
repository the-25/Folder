import { useEffect, useRef, useState } from 'react'
import { AudioLines, CircleAlert, Play } from 'lucide-react'
import { PlayerControls } from './PlayerControls'
import './media.css'

const formats = new Map(Object.entries({
  mp3: 'audio/mpeg', mp2: 'audio/mpeg', wav: 'audio/wav', wave: 'audio/wav',
  m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', oga: 'audio/ogg',
  ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm',
  aiff: 'audio/aiff', aif: 'audio/aiff', wma: 'audio/x-ms-wma', amr: 'audio/amr',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mkv: 'video/x-matroska', avi: 'video/x-msvideo', ogv: 'video/ogg',
  mpg: 'video/mpeg', mpeg: 'video/mpeg', '3gp': 'video/3gpp', wmv: 'video/x-ms-wmv',
}))

function mimeOf(file: File) {
  const declared = file.type.toLowerCase().split(';')[0].trim()
  const extension = file.name?.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  const inferred = formats.get(extension ?? '')
  if (/^(audio|video)\/(?!unknown$|octet-stream$).+/.test(declared)) return declared
  return inferred
}

export function mediaType(file: File): 'audio' | 'video' | undefined {
  const mime = mimeOf(file)
  if (mime) return mime.startsWith('video/') ? 'video' : 'audio'
}

type MediaProps = { file: File, en: boolean, expanded?: boolean, covered?: boolean }
type MediaSource = { file: File, url: string, detached: boolean }

export function Media({file, en, expanded = false, covered = false}: MediaProps) {
  const root = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const [visible, setVisible] = useState(expanded)
  const [source, setSource] = useState<MediaSource>()
  const [detach, setDetach] = useState(false)
  const [failed, setFailed] = useState(false)
  const [track, setTrack] = useState<'audio' | 'video'>()
  const [paused, setPaused] = useState(false)
  const type = mediaType(file)
  const isVideo = type === 'video' && track !== 'audio'
  const url = source?.file === file && source.detached === detach ? source.url : undefined

  useEffect(() => {
    setFailed(false)
    setTrack(undefined)
    setDetach(false)
    setPaused(false)
  }, [file])

  // Avoid preparing every video when a large library is first opened.
  useEffect(() => {
    const node = root.current!
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting && entry.intersectionRatio > 0)
    }, { threshold: [0, .01] })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const prepare = visible || source?.file === file
  useEffect(() => {
    if (!prepare || !type || !file.size) return
    let active = true
    let objectUrl: string | undefined
    const mime = mimeOf(file)!
    async function prepareUrl() {
      try {
        // The ordinary path shares the original bytes. Some WebViews cannot
        // seek through an IndexedDB-backed file. Retry with independent bytes.
        const bytes = detach ? await new Response(file.stream()).blob() : file
        if (!active) return
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }))
        setSource({file, url:objectUrl, detached:detach})
      } catch {
        if (active) setFailed(true)
      }
    }
    void prepareUrl()
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [file, type, prepare, detach])

  useEffect(() => {
    const player = video.current ?? audio.current
    if (!player || !url || failed) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let active = true
    function update() {
      if (!active || !player) return
      if (document.hidden || !visible || (!expanded && document.querySelector('dialog[open]'))) {
        player.pause()
        return
      }
      // No playback starts until the browser has confirmed a video track.
      if (expanded || track !== 'video' || player !== video.current) return
      if (covered || motion.matches) {
        player.pause()
        setPaused(true)
        return
      }
      player.muted = true
      void player.play().then(() => {
        if (active) setPaused(false)
      }).catch(error => {
        if (active && error.name !== 'AbortError') setPaused(true)
      })
    }
    const dialogs = new MutationObserver(update)
    if (!expanded) dialogs.observe(document.body, { attributes: true, attributeFilter: ['open'], subtree: true })
    document.addEventListener('visibilitychange', update)
    motion.addEventListener('change', update)
    update()
    return () => {
      active = false
      dialogs.disconnect()
      document.removeEventListener('visibilitychange', update)
      motion.removeEventListener('change', update)
      // Metadata can arrive after a user has already pressed Play in the viewer.
      // Keep that gesture alive when only the track information changes.
      if (!player.isConnected) player.pause()
    }
  }, [visible, expanded, url, track, failed, covered])

  function playbackError() {
    if (!source || source.detached) setFailed(true)
    else {
      setTrack(undefined)
      setDetach(true)
    }
  }

  const unavailable = failed || !type || !file.size
  const className = 'stash-media ' + (expanded ? 'sm-expanded ' : '') + (isVideo ? 'sm-video' : 'sm-audio')
  return <div className={className} ref={root}>
    {unavailable ? <div className="sm-error" role="status">
      <CircleAlert aria-hidden="true" />
      {!file.size ? (en ? 'The file is empty.' : 'Файл пуст.') :
        en ? 'Cannot play this file. It may be damaged or use an unsupported codec.'
           : 'Не удалось воспроизвести файл. Возможно, он повреждён или кодек не поддерживается.'}
    </div> : url && (isVideo ? <>
      <video key={url} ref={video} src={url} playsInline muted={!expanded} loop={!expanded}
        preload="metadata" aria-label={file.name}
        onLoadedMetadata={({currentTarget:player}) => {
          if (expanded && player.videoHeight) player.style.setProperty('--ratio',String(player.videoWidth/player.videoHeight))
          setTrack(player.videoWidth > 0 ? 'video' : 'audio')
        }}
        onError={playbackError} />
      {expanded && <PlayerControls key={url + '#controls'} media={video} en={en} fullscreenTarget={root} />}
      {!expanded && paused && <Play className="sm-play" aria-hidden="true" />}
    </> : <>
      {expanded && <div className="sm-audio-mark"><AudioLines className="sm-wave" aria-hidden="true" /></div>}
      <audio key={url} ref={audio} src={url} preload="metadata" aria-label={file.name}
        onError={playbackError} />
      <PlayerControls key={url + '#controls'} media={audio} en={en} compact={!expanded} />
    </>)}
  </div>
}


