import { useEffect, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'

type PlayerControlsProps = {
  media: RefObject<HTMLMediaElement | null>
  fullscreenTarget?: RefObject<HTMLDivElement | null>
  en: boolean
  compact?: boolean
}

const mediaEvents = ['loadedmetadata', 'durationchange', 'timeupdate', 'play', 'pause', 'ended', 'volumechange', 'emptied']

function formatTime(seconds: number) {
  const whole = Math.floor(seconds)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor(whole / 60) % 60
  const remainder = String(whole % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`
}

function rangeStyle(ratio: number): CSSProperties {
  return { '--sm-progress': `${ratio * 100}%` } as CSSProperties
}

export function PlayerControls({ media, fullscreenTarget, en, compact = false }: PlayerControlsProps) {
  const [state, setState] = useState({ time: 0, duration: 0, volume: 1, muted: false, playing: false, ready: false })
  const [fullscreen, setFullscreen] = useState(false)
  const [error, setError] = useState('')
  const t = (ru: string, english: string) => en ? english : ru

  useEffect(() => {
    const player = media.current
    if (!player) return
    function update() {
      if (!player) return
      setState({
        time: player.currentTime,
        duration: Number.isFinite(player.duration) ? player.duration : 0,
        volume: player.volume,
        muted: player.muted,
        playing: !player.paused && !player.ended,
        ready: player.readyState >= HTMLMediaElement.HAVE_METADATA,
      })
    }
    for (const event of mediaEvents) player.addEventListener(event, update)
    update()
    return () => { for (const event of mediaEvents) player.removeEventListener(event, update) }
  }, [media])

  useEffect(() => {
    if (!fullscreenTarget) return
    function update() { setFullscreen(document.fullscreenElement === fullscreenTarget?.current) }
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [fullscreenTarget])

  function togglePlayback() {
    const player = media.current
    if (!player) return
    setError('')
    if (!player.paused && !player.ended) player.pause()
    else void player.play().catch(error => {
      if (player.isConnected && error.name !== 'AbortError') setError(t('Не удалось начать воспроизведение.', 'Could not start playback.'))
    })
  }

  function seek(time: number) {
    if (!media.current || !state.duration) return
    media.current.currentTime = Math.max(0, Math.min(time, state.duration))
    setState(current => ({ ...current, time: media.current?.currentTime ?? current.time }))
  }

  function toggleMute() {
    const player = media.current
    if (!player) return
    if (player.volume === 0) {
      player.volume = 1
      player.muted = false
    } else player.muted = !player.muted
  }

  async function toggleFullscreen() {
    const target = fullscreenTarget?.current
    if (!target) return
    setError('')
    try {
      if (document.fullscreenElement === target) await document.exitFullscreen()
      else if (document.fullscreenEnabled) await target.requestFullscreen()
      else {
        const player = media.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
        if (!player?.webkitEnterFullscreen) throw new Error('Fullscreen is unavailable')
        player.webkitEnterFullscreen()
      }
    } catch {
      setError(t('Полноэкранный режим недоступен.', 'Fullscreen is unavailable.'))
    }
  }

  const position = Math.min(state.time, state.duration)
  const volume = state.muted ? 0 : state.volume
  const elapsed = formatTime(state.time)
  const total = state.duration ? formatTime(state.duration) : '–:–'
  const playLabel = state.playing ? t('Пауза', 'Pause') : t('Воспроизвести', 'Play')
  const muteLabel = volume ? t('Выключить звук', 'Mute') : t('Включить звук', 'Unmute')
  const fullscreenLabel = fullscreen ? t('Выйти из полноэкранного режима', 'Exit fullscreen') : t('На весь экран', 'Fullscreen')

  return <div className={`sm-controls${compact ? ' sm-controls-compact' : ''}`} role="group"
    aria-label={t('Управление воспроизведением', 'Playback controls')}>
    <button className="sm-toggle" type="button" disabled={!state.ready} aria-label={playLabel} title={playLabel} onClick={togglePlayback}>
      {state.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
    </button>
    <div className="sm-timeline">
      <input className="sm-range sm-seek" type="range" min={0} max={state.duration || 1} step="any"
        disabled={!state.duration} value={position} style={rangeStyle(state.duration ? position / state.duration : 0)}
        aria-label={t('Позиция воспроизведения', 'Playback position')} aria-valuetext={`${elapsed} / ${total}`}
        onChange={event => seek(event.currentTarget.valueAsNumber)} onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
          event.preventDefault()
          seek(position + (event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 5 : -5))
        }} />
      <div className="sm-times" aria-hidden="true"><span>{elapsed}</span><span>{total}</span></div>
    </div>
    <div className="sm-sound">
      <button className="sm-icon" type="button" aria-label={muteLabel} title={muteLabel} onClick={toggleMute}>
        {volume ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
      </button>
      {!compact && <input className="sm-range sm-volume" type="range" min={0} max={100} step={1}
        value={Math.round(volume * 100)} style={rangeStyle(volume)}
        aria-label={t('Громкость', 'Volume')} aria-valuetext={`${Math.round(volume * 100)}%`}
        onChange={event => {
          const player = media.current
          if (!player) return
          player.volume = event.currentTarget.valueAsNumber / 100
          player.muted = false
        }} />}
    </div>
    {fullscreenTarget && <button className="sm-icon" type="button" aria-label={fullscreenLabel} title={fullscreenLabel}
      onClick={() => void toggleFullscreen()}>
      {fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
    </button>}
    {error && <div className="sm-player-error" role="status">{error}</div>}
  </div>
}
