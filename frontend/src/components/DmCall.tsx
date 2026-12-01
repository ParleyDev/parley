import { useShallow } from 'zustand/react/shallow'
import { Hand, HeadphoneOff, Maximize2, Mic, MicOff, Minimize2, Monitor, MonitorOff, MonitorUp, Music2, Phone, Video, VideoOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { playSfx, sfxEnabled } from '../lib/sfx'
import { useStore, voiceParticipants } from '../store'
import ContextMenu, { useContextMenu } from './ContextMenu'
import { useUserMenu } from './UserContextMenu'
import { useUserAudioMap } from '../lib/userAudio'
import type { DmChannel, User, VoiceState } from '../lib/types'
import SoundboardPicker from './SoundboardPicker'
import { HandBadge, HandButton, RaisedHands, lowerHand, useLowersHands } from './Hands'
import { ConnQuality, ReactButton, StreamViewers, TileReactions, ZoomPan } from './CallExtras'
import { ActivitiesButton, ActivityChips, ActivityFrame, ClipButton } from './Activities'
import { loadActivities, useActivities, useCallActivities } from '../lib/activities'
import { CameraMenu, ControlBar, ControlButton, ControlGroup, HangUpButton, MicMenu, PhoneMore, ScreenMenu, SplitControl } from './CallControls'
import PhoneStage, { ExpandButton } from './PhoneStage'
import { usePhone } from '../lib/swipe'
import { useResizableHeight } from '../lib/resize'
import { screenShareSupported, voice } from '../lib/voice'
import Avatar from './Avatar'
import CallLock from './CallLock'
import VideoTile, { FitToggle, StopWatching, StreamGate, useVideoFit } from './VideoTile'
import { useT } from '../lib/i18n'
import { nameOf } from '../lib/dm'
import { ReconnectingPill } from './CallStatus'
import { useKeybindMap } from '../lib/keybinds'
import { useCallFullscreen, useClickOrDouble } from '../lib/callView'

type Tile = { key: string; userId: string; kind: 'camera' | 'screen'; user: User | undefined; state: VoiceState; stream: MediaStream | null; isMe: boolean }

const DEFAULT_HEIGHT = 360

/**
 * A call inside a DM: a resizable stage of participant tiles (camera, screen share or avatar) above the chat, with
 * the call controls. Click a tile to focus it, double-click (or the corner button) for fullscreen; drag the bottom
 * edge to make the stage taller or shorter.
 */
export default function DmCall({ channel }: { channel: DmChannel }) {
  const participants = useStore(useShallow((s) => voiceParticipants(s, channel.id)))
  const users = useStore((s) => s.users)
  const notes = useStore((s) => s.notes)
  const me = useStore((s) => s.user)
  const myChannel = useStore((s) => s.myVoiceChannelId)
  const keybinds = useKeybindMap()
  // In this call from another window or device: joining here moves you over.
  const elsewhere = useStore((s) => !!s.user && s.voiceStates[s.user.id]?.channel_id === channel.id && s.myVoiceChannelId !== channel.id)
  const connecting = useStore((s) => s.voiceConnecting)
  const speaking = useStore((s) => s.speaking)
  const selfMute = useStore((s) => s.selfMute)
  const selfDeaf = useStore((s) => s.selfDeaf)
  const localCamera = useStore((s) => s.localCamera)
  const localScreen = useStore((s) => s.localScreen)
  const remoteMedia = useStore((s) => s.remoteMedia)
  const hidden = useUserAudioMap()
  // Right-click a tile: the person's menu, with their volume and local mute while you're in the call.
  const userMenu = useUserMenu(null)
  const tileMenu = useContextMenu()
  const lowersHands = useLowersHands(channel.id)
  const watching = useStore((s) => s.watching)
  const [focused, setFocused] = useState<string | null>(null)
  // Phones: a tile or the Activity across the whole screen ('activity' for the Activity).
  const phone = usePhone()
  const [phoneStage, setPhoneStage] = useState<string | null>(null)
  const [board, setBoard] = useState(false)
  const t = useT()
  const videoFit = useVideoFit()
  const stage = useResizableHeight('dmCall', DEFAULT_HEIGHT, 160, 0.8)
  const fs = useCallFullscreen<HTMLElement>()
  const clicks = useClickOrDouble()
  const inThis = myChannel === channel.id
  const exitFullscreen = fs.exit
  useEffect(() => { if (!inThis) exitFullscreen() }, [inThis, exitFullscreen])
  const activities = useCallActivities(channel.id)
  const openActivity = useActivities((s) => s.open)
  const activity = inThis ? activities.find((a) => a.id === openActivity) : undefined
  useEffect(() => { if (inThis) void loadActivities(channel.id) }, [channel.id, inThis])
  const notInCall = channel.recipients.filter((r) => !participants.some((p) => p.user_id === r.id))

  const tiles: Tile[] = []
  for (const p of participants) {
    const isMe = me?.id === p.user_id
    const user = users[p.user_id] ?? (isMe && me ? me : undefined) ?? channel.recipients.find((r) => r.id === p.user_id)
    const media = isMe ? { camera: localCamera, screen: localScreen } : remoteMedia[p.user_id]
    if (p.self_stream) tiles.push({ key: `${p.user_id}:screen`, userId: p.user_id, kind: 'screen', user, state: p, stream: media?.screen ?? null, isMe })
    // A camera you hid in their user menu shows their avatar instead.
    tiles.push({ key: `${p.user_id}:camera`, userId: p.user_id, kind: 'camera', user, state: p, stream: p.self_video && !(!isMe && hidden[p.user_id]?.hideVideo) ? media?.camera ?? null : null, isMe })
  }
  const screenKeys = tiles.filter((tile) => tile.kind === 'screen').map((tile) => tile.key).join(',')
  // Auto-focus a newly started screen share; drop focus if that tile went away.
  useEffect(() => {
    const keys = screenKeys ? screenKeys.split(',') : []
    setFocused((f) => {
      if (f && !tiles.some((tile) => tile.key === f)) return keys[0] ?? null
      if (!f && keys.length) return keys[0]
      return f
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKeys, tiles.length])

  // Outgoing ring: you are the only one in the call → ring every few seconds until someone picks up (45 s max).
  // Only before anyone has joined: when the other person hangs up, you're simply alone in the call, no ringing.
  const alone = inThis && participants.length === 1 && participants[0]?.user_id === me?.id
  const [hadCompany, setHadCompany] = useState(false)
  useEffect(() => { if (!inThis) setHadCompany(false); else if (participants.length > 1) setHadCompany(true) }, [inThis, participants.length])
  const waiting = alone && !hadCompany
  useEffect(() => {
    const w = window as unknown as { __parleyOutRing?: boolean }
    if (!waiting || !sfxEnabled('outgoing_ring')) { w.__parleyOutRing = false; return }
    w.__parleyOutRing = true
    playSfx('outgoing_ring')
    const timer = setInterval(() => playSfx('outgoing_ring'), 3000)
    const cutoff = setTimeout(() => { clearInterval(timer); w.__parleyOutRing = false }, 45_000)
    return () => { clearInterval(timer); clearTimeout(cutoff); w.__parleyOutRing = false }
  }, [waiting])
  if (participants.length === 0 && !inThis) return null
  const focusTile = focused ? tiles.find((tile) => tile.key === focused) : undefined
  const strip = focusTile ? tiles.filter((tile) => tile.key !== focused) : []
  // Fullscreen is the whole call with its controls; a single click waits a moment so a double click doesn't flip the focus twice.
  const fullscreenTile = (key: string) => { if (!fs.on) setFocused(key); fs.toggle() }

  const renderTile = (tile: Tile, big: boolean, cell = false) => {
    const handUp = tile.kind === 'camera' && !!tile.state.hand_raised_at
    const talking = tile.kind === 'camera' && !!speaking[tile.userId]
    const name = (tile.user ? nameOf(tile.user, notes) : '') || t('User')
    return (
      <div key={tile.key} onClick={() => { if (phone) { if (!phoneStage) setPhoneStage(tile.key) } else clicks.click(() => setFocused((f) => (f === tile.key ? null : tile.key))) }} onDoubleClick={(e) => { e.stopPropagation(); if (!phone) clicks.double(() => fullscreenTile(tile.key)) }}
        onContextMenu={(e) => { if (!tile.isMe || tile.kind === 'camera') tileMenu.open(e, [...(handUp && (tile.isMe || lowersHands) ? [{ label: t('Lower Hand'), icon: <Hand size={16} />, onClick: () => { void lowerHand(channel.id, tile.userId) } }, 'sep' as const] : []), ...userMenu({ id: tile.userId, display_name: name }, e.currentTarget.getBoundingClientRect())]) }}
        className={`group relative min-h-0 min-w-0 overflow-hidden rounded-xl bg-bg-2 border-2 transition-colors cursor-pointer ${talking ? 'border-success' : handUp ? 'border-warn' : 'border-line'} ${big || cell ? 'h-full w-full' : 'aspect-video'}`}
        data-call-tile={tile.key} data-tile-big={big ? '1' : '0'} title={big ? t('Click to return to the grid · double-click for fullscreen') : t('Click to focus · double-click for fullscreen')}
        {...(tile.kind === 'camera' ? { 'data-call-participant': tile.userId } : { 'data-call-screen': tile.userId })}>
        {tile.kind === 'screen' && !tile.isMe && !watching[tile.userId] ? (
          <StreamGate user={tile.user} big={big} canWatch={inThis} onWatch={() => voice.watch(tile.userId, true)} channelId={channel.id} />
        ) : tile.stream && tile.kind === 'screen' ? (
          <ZoomPan><VideoTile stream={tile.stream} mirror={false} contain /></ZoomPan>
        ) : tile.stream ? (
          <VideoTile stream={tile.stream} mirror={tile.isMe && tile.kind === 'camera'} contain={videoFit === 'fit' || tile.kind === 'screen'} />
        ) : tile.kind === 'screen' ? (
          <div className="h-full w-full flex flex-col items-center justify-center gap-2 text-text-2"><Monitor size={big ? 64 : 32} /><span className="text-sm">{t('Loading stream…')}</span></div>
        ) : (
          <div className="h-full w-full flex items-center justify-center">
            <div className={`rounded-full transition-shadow ${talking ? 'ring-4 ring-success/70' : ''}`}>
              {tile.user ? <Avatar user={tile.user} size={big ? 160 : 80} /> : <div className="h-20 w-20 rounded-full bg-bg-4" />}
            </div>
          </div>
        )}
        <span className="absolute left-2 bottom-2 flex items-center gap-1 rounded-md bg-bg-0/80 px-1.5 py-0.5 text-xs font-semibold">
          {tile.kind === 'screen' && <Monitor size={12} className="text-success" />}
          <span className="truncate max-w-[160px]">{tile.kind === 'screen' ? t('{name}\'s screen', { name }) : name}</span>
          {tile.kind === 'camera' && (tile.state.self_deaf ? <HeadphoneOff size={12} className="text-danger" /> : tile.state.self_mute ? <MicOff size={12} className="text-danger" /> : null)}
        </span>
        {tile.kind === 'screen' && <span className="absolute left-2 top-2 rounded-md bg-danger px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-white">{t('LIVE')}</span>}
        {tile.kind === 'screen' && <StreamViewers streamerId={tile.userId} channelId={channel.id} />}
        {tile.kind === 'camera' && <TileReactions userId={tile.userId} />}
        {tile.kind === 'camera' && <HandBadge channelId={channel.id} userId={tile.userId} />}
        <div className="absolute right-2 bottom-2 flex items-center gap-1">
          {tile.kind === 'camera' && !tile.isMe && inThis && <ConnQuality userId={tile.userId} />}
          {tile.stream && tile.kind === 'camera' && <FitToggle />}
          {tile.kind === 'screen' && !tile.isMe && watching[tile.userId] && <StopWatching onStop={() => voice.watch(tile.userId, false)} />}
          <button type="button" onClick={(e) => { e.stopPropagation(); fullscreenTile(tile.key) }} title={fs.on ? t('Exit Fullscreen') : t('Fullscreen')} aria-label={fs.on ? t('Exit Fullscreen') : t('Fullscreen')} className="rounded-md bg-bg-0/80 p-1.5 text-text-1 opacity-0 group-hover:opacity-100 hover:text-text-0" data-tile-fullscreen>{fs.on ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
        </div>
      </div>
    )
  }

  // Grid cells share the stage height evenly; columns are capped at 16:9 of a row so tiles stay video-shaped.
  const cols = Math.min(tiles.length, tiles.length <= 4 ? 2 : 3)
  const rows = Math.max(1, Math.ceil(tiles.length / cols))
  const rowHeight = Math.max(80, (stage.height - 80 - (rows - 1) * 12) / rows)
  return (
    <section ref={(el) => { stage.setContainer(el?.parentElement ?? null); fs.ref.current = el }} style={fs.on ? undefined : { height: stage.height }} className={fs.on ? `fixed inset-0 z-[35] bg-bg-0 px-4 pt-3 pb-2 flex flex-col ${fs.idle ? 'cursor-none' : ''}` : 'relative shrink-0 border-b border-line bg-bg-0 px-4 pt-3 pb-2 flex flex-col phone:h-auto phone:max-h-[55vh]'} data-dm-call data-call-height={stage.height} data-call-fullscreen={fs.on ? '1' : undefined}>
      {tileMenu.menu && <ContextMenu {...tileMenu.menu} onClose={tileMenu.close} label={t('Participant')} />}
      <div className="relative flex-1 min-h-0 flex flex-col gap-2">
        <ReconnectingPill channelId={channel.id} />
        {inThis && <ActivityChips channelId={channel.id} inCall />}
        {activity ? (
          <>
            <div className="relative flex-1 min-h-0"><ActivityFrame session={activity} />{phone && <ExpandButton onClick={() => setPhoneStage('activity')} />}</div>
            <div className="shrink-0 flex gap-2 overflow-x-auto">{tiles.map((tile) => <div key={tile.key} className="w-32 shrink-0">{renderTile(tile, false)}</div>)}</div>
          </>
        ) : tiles.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-sm text-text-2">{t('Connecting…')}</div>
        ) : focusTile ? (
          <>
            <div className="flex-1 min-h-0">{renderTile(focusTile, true)}</div>
            {strip.length > 0 && <div className="shrink-0 flex gap-2 overflow-x-auto">{strip.map((tile) => <div key={tile.key} className="w-40 shrink-0">{renderTile(tile, false)}</div>)}</div>}
          </>
        ) : (
          <div className="flex-1 min-h-0 grid gap-3 justify-center" data-call-grid style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, ${Math.round(rowHeight * 16 / 9)}px))`, gridAutoRows: 'minmax(0, 1fr)' }}>
            {tiles.map((tile) => renderTile(tile, false, true))}
          </div>
        )}
      </div>
      {inThis && notInCall.length > 0 && (
        <div className="mt-2 shrink-0 flex flex-wrap items-center justify-center gap-1.5 text-xs text-text-2" data-ring-row>
          <span>{t('Not here yet:')}</span>
          {notInCall.map((r) => (
            <button key={r.id} type="button" onClick={() => api.post(`/channels/${channel.id}/call/ring`, { user_ids: [r.id] }).then(() => useStore.getState().pushToast(t('Ringing {name}', { name: nameOf(r, notes) }))).catch((e: Error) => useStore.getState().pushToast(e.message, 'error'))}
              className="flex items-center gap-1.5 rounded-full border border-line bg-bg-1 py-0.5 pl-0.5 pr-2 text-text-1 hover:bg-bg-3" data-ring={r.id} title={t('Ring {name}', { name: nameOf(r, notes) })}>
              <Avatar user={users[r.id] ?? r} size={18} /><span className="max-w-[120px] truncate">{nameOf(r, notes)}</span><Phone size={12} className="text-success" />
            </button>
          ))}
        </div>
      )}
      <div className={`relative mt-2 shrink-0 flex justify-center pb-1 transition-opacity duration-200 ${fs.on && fs.idle ? 'pointer-events-none opacity-0' : ''}`} data-dm-controls data-controls-hidden={fs.on && fs.idle ? '1' : undefined}>
        <span className="absolute left-0 top-1/2 -translate-y-1/2 phone:hidden"><CallLock channelId={channel.id} /></span>
        <span className="absolute right-0 top-1/2 -translate-y-1/2 z-10"><RaisedHands channelId={channel.id} guildId={null} up /></span>
        {inThis ? (
          <ControlBar compact>
            <ControlGroup>
              <SplitControl chevronLabel={t('Microphone options')} menuKind="input" menu={(close) => <MicMenu close={close} />}>
                <ControlButton label={selfMute ? t('Unmute') : t('Mute')} on={selfMute || selfDeaf} tone="danger" keys={phone ? null : keybinds.toggleMute} onClick={() => voice.setMute(!selfMute)}>{selfMute || selfDeaf ? <MicOff size={18} /> : <Mic size={18} />}</ControlButton>
              </SplitControl>
              <SplitControl chevronLabel={t('Camera options')} menuKind="camera" menu={(close) => <CameraMenu close={close} />}>
                <ControlButton label={localCamera ? t('Turn Off Camera') : t('Turn On Camera')} on={!!localCamera} onClick={() => voice.toggleCamera()}>{localCamera ? <Video size={18} /> : <VideoOff size={18} />}</ControlButton>
              </SplitControl>
            </ControlGroup>
            {(() => {
              const extras = (
                <>
              <HandButton />
              <ReactButton />
              <span className="relative flex">
                <ControlButton label={t('Soundboard')} on={board} onClick={() => setBoard((b) => !b)} data-dm-soundboard=""><Music2 size={18} /></ControlButton>
                {board && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setBoard(false)} />
                    <div className="pop absolute bottom-full left-1/2 -translate-x-1/2 mb-3 z-40 w-[320px] max-w-[calc(100vw-16px)] rounded-xl bg-bg-1 border border-line shadow-2xl p-3" data-soundboard>
                      <div className="mb-2 font-bold text-sm">{t('Soundboard')}</div>
                      <SoundboardPicker onPlay={(id) => { api.post(`/channels/${channel.id}/soundboard/${id}`).catch((e: Error) => useStore.getState().pushToast(e.message, 'error')) }} />
                    </div>
                  </>
                )}
              </span>
              <ActivitiesButton channelId={channel.id} />
              <ClipButton />
              {(screenShareSupported() || localScreen) && (
                <SplitControl chevronLabel={t('Screen share options')} menuKind="screen" align="end" menu={(close) => <ScreenMenu close={close} />}>
                  <ControlButton label={localScreen ? t('Stop Sharing') : t('Share Your Screen')} on={!!localScreen} onClick={() => voice.toggleScreen()} data-call-screen="">{localScreen ? <MonitorOff size={18} /> : <MonitorUp size={18} />}</ControlButton>
                </SplitControl>
              )}
                </>
              )
              return phone ? <PhoneMore>{extras}</PhoneMore> : <ControlGroup>{extras}</ControlGroup>
            })()}
            <HangUpButton label={t('Leave Call')} onClick={() => voice.leave()} data-call-leave="" />
          </ControlBar>
        ) : (
          <button onClick={() => voice.join(channel.id)} disabled={connecting} title={t('Join Call')} className="h-10 px-6 rounded-xl bg-success text-black font-bold flex items-center gap-2 hover:bg-success/80 disabled:opacity-50" data-join-call data-call-elsewhere={elsewhere ? '1' : undefined}><Phone size={18} /> {elsewhere ? t('Join on this device') : myChannel ? t('Switch to this call') : t('Join Call')}</button>
        )}
      </div>
      {phone && phoneStage && (() => {
        const tile = phoneStage === 'activity' ? null : tiles.find((x) => x.key === phoneStage)
        if (phoneStage === 'activity' ? !activity : !tile) { queueMicrotask(() => setPhoneStage(null)); return null }
        return (
          <PhoneStage title={(tile?.user ? nameOf(tile.user, notes) : '') || t('Call')} onClose={() => setPhoneStage(null)}>
            {tile ? renderTile(tile, true) : <ActivityFrame session={activity!} />}
          </PhoneStage>
        )
      })()}
      <div {...stage.handleProps} />
    </section>
  )
}
