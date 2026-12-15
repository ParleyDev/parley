import { loadThemes, setThemes, type ColorTheme } from './colorThemes'
import { loadCosmetics, setCosmetics, type CosmeticRow } from './cosmetics'
import { folderChanged } from './assetCatalog'
import { loadCustomBadges, setCustomBadges, type CustomBadge } from './customBadges'
import { desktop, desktopBridge, isOverlay } from './desktop'
import { pushCaption } from './captions'
import { mentionsMe, silencedFor, shunned, useStore, type ReadyPayload } from '../store'
import { effective, mutedTarget, shouldNotify, type NotifSetting } from './notify'
import type { VoiceInvite } from '../store'
import { applyActivityUpdate, dispatchSessionEvent, type CallActivity } from './activities'
import type { Activity, Ban, Channel, CommunitySlim, DmChannel, Emoji, Guild, Member, Message, Poll, PrivateUser, Relationship, Role, Sound, Sticker, ThreadInfo, TypingIndicator, User, VoiceState } from './types'
import { voice } from './voice'
import type { E2eeSignal } from './e2ee'
import { playSfx } from './sfx'
import { getNotifPrefs } from './notifPrefs'
import { getPrefs, streamerHides } from './prefs'
import { log } from './log'
import { communityOfChannel, communitySuppresses, NO_COMMUNITIES, NO_FOLLOWS } from './communities'
import { studio } from './studio'
import { onComments as onDawComments, onPresence as onDawPresence, onReconnect as onDawReconnect, onRemote as onDawEdit, onTransport as onDawTransport, retrySync as retryDawSync, useDaw } from './daw'
import { isNative, registerPush } from './native'
import { clearChannelNotifications, refreshPush } from './webpush'
import { markJoined } from './welcome'
import { dropObserved, loadObserved, observationId, type Observation } from './observe'
import { receive as receiveSettings } from './settingsSync'
import { builtinUrl } from './builtinSounds'
import { desktopNotify, notifyMessage } from './desktopNotify'
import { emitCallReaction } from './callReactions'
import { useScheduled, type Scheduled } from './scheduled'
import { t } from './i18n'
import { globalName, nameIn, shownName } from './names'

type Ev = { s?: number; i?: string } & (
  | { t: 'READY'; d: ReadyPayload }
  | { t: 'RESUMED'; d: { replayed: number; from: number } }
  | { t: 'RESYNC'; d: unknown }
  | { t: 'PONG'; d: unknown }
  | { t: 'MESSAGE_CREATE' | 'MESSAGE_UPDATE'; d: { message: Message; guild_id: string | null } }
  | { t: 'MESSAGE_DELETE'; d: { id: string; channel_id: string } }
  | { t: 'MESSAGE_DELETE_BULK'; d: { ids: string[]; channel_id: string } }
  | { t: 'REACTION_ADD' | 'REACTION_REMOVE'; d: { message_id: string; channel_id: string; user_id: string; emoji: string; burst?: boolean } }
  | { t: 'BOOKMARK_REMINDER'; d: { message: Message; guild_id: string | null; channel_name: string } }
  | { t: 'SCHEDULED_MESSAGE_CREATE' | 'SCHEDULED_MESSAGE_UPDATE'; d: Scheduled }
  | { t: 'SCHEDULED_MESSAGE_DELETE'; d: { id: string; message_id?: string; channel_id?: string } }
  | { t: 'POLL_UPDATE'; d: { channel_id: string; message_id: string; poll: Poll } }
  | { t: 'THREAD_UPDATE'; d: ThreadInfo }
  | { t: 'TYPING_START'; d: { channel_id: string; user_id: string; indicator?: TypingIndicator } }
  | { t: 'PRESENCE_UPDATE'; d: { user_id: string; online: boolean; platforms?: string[]; idle?: boolean } }
  | { t: 'ACTIVITY_UPDATE'; d: { user_id: string; activity: Activity | null } }
  | { t: 'FAMILY_UPDATE'; d: Record<string, never> }
  | { t: 'CALL_ACTIVITY_UPDATE'; d: CallActivity | { id: string; channel_id: string; ended: true } }
  | { t: 'CALL_ACTIVITY_STATE'; d: { id: string; state: unknown; user_id: string } }
  | { t: 'CALL_ACTIVITY_MESSAGE'; d: { id: string; data: unknown; user_id: string } }
  | { t: 'USER_UPDATE'; d: User }
  | { t: 'AGE_UPDATE'; d: object }
  | { t: 'STANDING_UPDATE'; d: object }
  | { t: 'USER_SETTINGS_UPDATE'; d: Partial<PrivateUser> }
  | { t: 'OBSERVE_START'; d: Observation }
  | { t: 'OBSERVE_END'; d: { guild_id?: string; channel_id?: string } }
  | { t: 'GUILD_CREATE'; d: Guild & { channels: Channel[]; roles: Role[]; communities?: CommunitySlim[]; community_follows?: string[] } }
  | { t: 'GUILD_MEMBER_UPDATE'; d: Member }
  | { t: 'ROLE_UPDATE'; d: { guild_id: string; role: Role } }
  | { t: 'ROLE_DELETE'; d: { guild_id: string; id: string } }
  | { t: 'ROLES_SYNC'; d: { guild_id: string; roles: Role[] } }
  | { t: 'RELATIONSHIP_ADD'; d: Relationship }
  | { t: 'RELATIONSHIP_REMOVE'; d: { user_id: string } }
  | { t: 'GUILD_UPDATE'; d: Guild }
  | { t: 'GUILD_EMOJIS_UPDATE'; d: { guild_id: string; emojis: Emoji[] } }
  | { t: 'INSTANCE_UPDATE'; d: { registration_enabled: boolean; announcement: string } }
  | { t: 'THEMES_UPDATE'; d: { themes: ColorTheme[] } }
  | { t: 'COSMETICS_UPDATE'; d: { cosmetics: CosmeticRow[] } }
  | { t: 'BADGES_UPDATE'; d: { badges: CustomBadge[] } }
  | { t: 'SESSION_REVOKED'; d: { reason: string } }
  | { t: 'NOTIFICATION_SETTINGS_UPDATE'; d: NotifSetting & { deleted?: boolean } }
  | { t: 'GUILD_STICKERS_UPDATE'; d: { guild_id: string; stickers: Sticker[] } }
  | { t: 'GUILD_DELETE'; d: { id: string; unavailable?: boolean; reason?: 'deleted' | 'takedown'; name?: string } }
  | { t: 'GUILD_MEMBER_ADD'; d: Member }
  | { t: 'GUILD_MEMBER_REMOVE'; d: { guild_id: string; user_id: string } }
  | { t: 'GUILD_BAN_ADD'; d: Ban }
  | { t: 'GUILD_BAN_REMOVE'; d: { guild_id: string; user_id: string } }
  | { t: 'CHANNEL_CREATE' | 'CHANNEL_UPDATE'; d: Channel | DmChannel }
  | { t: 'CHANNEL_DELETE'; d: { id: string; guild_id: string | null } }
  | { t: 'READ_STATE_UPDATE'; d: { channel_id: string; last_read_msg: string } }
  | { t: 'READ_RECEIPT'; d: { channel_id: string; user_id: string; message_id: string } }
  | { t: 'VOICE_LISTENED'; d: { channel_id: string; message_id: string; attachment_id: string; user_id: string } }
  | { t: 'AUDIO_PLAYED'; d: { channel_id: string; message_id: string; attachment_id: string; user_id: string; plays: number } }
  | { t: 'SOUNDBOARD_PLAY'; d: { channel_id: string; guild_id: string | null; user_id: string; sound: Sound & { builtin?: boolean }; entrance?: boolean } }
  | { t: 'SOUNDBOARD_UPDATE'; d: { guild_id: string; sounds: Sound[] } }
  | { t: 'EVENT_UPDATE'; d: { guild_id: string } }
  | { t: 'EVENT_START'; d: { id: string; guild_id: string; name: string; channel_id: string | null; location: string } }
  | { t: 'STUDIO_UPDATE'; d: { channel_id: string } }
  | { t: 'STUDIO_SESSION'; d: { channel_id: string; action: 'start' | 'stop'; session_id: string; name?: string; started_at?: string; armed?: string[] | null; bpm?: number; beats?: number; click?: boolean; count_in_ms?: number } }
  | { t: 'STUDIO_TRACK'; d: { channel_id: string; session_id: string; track_id: string; user_id: string; size: number } }
  | { t: 'STUDIO_PROJECT'; d: Parameters<typeof onDawEdit>[0] & { channel_id: string } }
  | { t: 'STUDIO_PROJECTS'; d: { channel_id: string } }
  | { t: 'STUDIO_GATHERING'; d: { channel_id: string } }
  | { t: 'STUDIO_TRANSPORT'; d: { project_id: string; play_from_ms: number; play_at: string | null; play_by: string | null } }
  | { t: 'STUDIO_PRESENCE'; d: Parameters<typeof onDawPresence>[0] & { channel_id: string } }
  | { t: 'STUDIO_COMMENTS'; d: { channel_id: string; project_id: string } }
  | { t: 'STUDIO_VERSIONS'; d: { channel_id: string; project_id: string } }
  | { t: 'VOICE_STATE_UPDATE'; d: VoiceState }
  | { t: 'VOICE_SIGNAL'; d: { from: string; channel_id: string; data: SignalData } }
  | { t: 'VOICE_ERROR'; d: { message: string } }
  | { t: 'VOICE_MOVE'; d: { guild_id: string; channel_id: string } }
  | { t: 'VOICE_DISCONNECT'; d: { guild_id: string } }
  | { t: 'COMMUNITY_CREATE'; d: CommunitySlim }
  | { t: 'COMMUNITY_UPDATE'; d: CommunitySlim }
  | { t: 'COMMUNITY_DELETE'; d: { id: string; guild_id: string } }
  | { t: 'COMMUNITY_FOLLOW_UPDATE'; d: { guild_id: string; community_id: string; following: boolean } }
  | { t: 'GUILD_CUSTOMIZE_UPDATE'; d: { guild_id: string; hidden_channels: string[] } }
  | { t: 'THREAD_MEMBER_UPDATE'; d: { thread_id: string; joined: boolean } }
  | { t: 'DIRECTORY_UPDATE'; d: { channel_id: string } }
  | { t: 'APPLICATION_COMMANDS_UPDATE'; d: { application_id: string; guild_id: string | null } }
  | { t: 'INTERACTION_FAILED'; d: { id: string; name: string; label?: string; application: string } }
  | { t: 'INTERACTION_MODAL'; d: { interaction_id: string; modal: import('../components/modals/AppModal').AppForm } }
  | { t: 'APPEAL_UPDATE'; d: { guild_id: string; guild_name: string; status: string; reason: string } }
  | { t: 'APPLICATION_UPDATE'; d: { guild_id: string; status: string; reason: string } }
  | { t: 'CALL_DECLINE' | 'CALL_RING'; d: { channel_id: string; user_id: string } }
  | { t: 'MEMBER_WARNING'; d: { id: string; guild_id: string; guild_name: string; reason: string } }
  | { t: 'VOICE_REACTION'; d: { channel_id: string; user_id: string; emoji: string } }
  | { t: 'CALL_CAPTION'; d: { channel_id: string; user_id: string; text: string } }
  | { t: 'VOICE_INVITE'; d: VoiceInvite })

export type SignalData = { type: 'offer' | 'answer'; sdp: string } | { type: 'candidate'; candidate: RTCIceCandidateInit | null }
  /** Mesh: ask a streamer to start (on) or stop sending us their screen share. */
  | { type: 'watch'; on: boolean }
  /** End-to-end encrypted calls: key agreement (lib/e2ee.ts). */
  | E2eeSignal

let socket: WebSocket | null = null
/** Where this client runs, for the presence indicator: the native apps say so; VR browsers by user agent; else web. */
export function clientPlatform(): 'web' | 'desktop' | 'mobile' | 'vr' {
  if (isNative()) return 'mobile'
  const ua = navigator.userAgent
  if (/ParleyDesktop|Electron|Tauri/i.test(ua)) return 'desktop'
  if (/OculusBrowser|Quest|Pico|VR|HorizonOS|WolvicBrowser/i.test(ua)) return 'vr'
  return 'web'
}

/** Highest event sequence number seen; sent back on reconnect so the server can replay the gap. */
let lastSeq = 0
/** Backend instance that numbered lastSeq; a resume is only valid against the same one. */
let instanceId: string | null = null
/** Debug counters (also handy for tests): how often we resumed vs. got a fresh READY. */
export const wsStats = { resumed: 0, ready: 0, replayed: 0, /** No input for this long counts as away (tests shorten it). */ idleAfter: 5 * 60_000, /** Re-check away now (tests). */ checkIdle: () => checkIdle(), /** Drop the socket as a network blip would (debugging/tests); it reconnects and resumes. */ drop: () => { socket?.close() }, /** Drop and forget the sequence: the next connect is a full READY (as after a server restart). */ resync: () => { lastSeq = 0; instanceId = null; socket?.close() } }
let retry = 0
let closedByUser = false
let pingTimer: ReturnType<typeof setInterval> | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

export function connectSocket() {
  const token = useStore.getState().token
  if (!token || socket) return
  closedByUser = false
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  const resume = lastSeq > 0 && useStore.getState().ready ? `&seq=${lastSeq}${instanceId ? `&instance=${instanceId}` : ''}` : ''
  reportedIdle = isAway()
  const ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}&platform=${clientPlatform()}${reportedIdle ? '&idle=1' : ''}&away_after=${Math.round(wsStats.idleAfter / 1000)}${resume}`)
  socket = ws

  ws.onopen = () => {
    log('info', 'ws open', resume ? 'resume' : 'fresh')
    retry = 0
    lastActivity = 0; activity()
    pingTimer = setInterval(() => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ op: 'ping' })) }, 25000)
  }
  ws.onmessage = (e) => {
    let ev: Ev
    try { ev = JSON.parse(e.data) } catch { return }
    if (typeof ev.s === 'number' && ev.s > lastSeq) lastSeq = ev.s
    if (typeof ev.i === 'string') instanceId = ev.i
    handle(ev)
  }
  ws.onclose = () => {
    log('info', 'ws closed', closedByUser ? 'by user' : 'unexpected')
    if (pingTimer) clearInterval(pingTimer)
    socket = null
    useStore.getState().setConnected(false)
    voice.onSocketLost()
    if (closedByUser) return
    const delay = Math.min(30000, 1000 * 2 ** retry++)
    reconnectTimer = setTimeout(async () => {
      // A rejected upgrade closes with an opaque code; probe the API to tell "server down" from "token expired".
      try {
        const r = await fetch('/api/users/@me', { headers: { Authorization: `Bearer ${useStore.getState().token}` } })
        if (r.status === 401) { useStore.getState().logout(); return }
      } catch { /* network down: keep retrying */ }
      connectSocket()
    }, delay)
  }
  ws.onerror = () => { /* onclose will fire */ }
}

/** Native app going to the background: close the socket cleanly, so pushes start straight away (a suspended app's
 *  socket otherwise lingers, silent). The server shows the user idle for a while rather than offline at once. Not
 *  during a call, which needs it. */
let suspended = false
export function suspendSocket() {
  const ws = socket
  if (!ws || voice.currentChannel) return
  suspended = true
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ op: 'suspend' }))
  ws.onclose = null; ws.onmessage = null
  if (pingTimer) clearInterval(pingTimer)
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  socket = null
  ws.close()
  useStore.getState().setConnected(false)
}

/** Back in the foreground: reconnect at once (resuming, so missed events replay) rather than on the backoff. */
export function resumeSocket() {
  if (!suspended) return
  suspended = false; retry = 0
  connectSocket()
}

export function disconnectSocket() {
  closedByUser = true
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (pingTimer) clearInterval(pingTimer)
  socket?.close()
  socket = null
}

export function sendOp(payload: Record<string, unknown>): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify(payload))
  return true
}

export function sendTyping(channelId: string) {
  sendOp({ op: 'typing', channel_id: channelId })
}

/**
 * A fresh READY with a project open: whatever happened in it while we were away was not replayed, so the project
 * (with its comments), its takes and its versions are taken from the server again.
 */
function studioReconnect() {
  const p = useDaw.getState().project
  onDawReconnect()
  if (!p) return
  void useStore.getState().loadStudio(p.channel_id)
  window.dispatchEvent(new CustomEvent('parley-studio-takes', { detail: p.channel_id }))
  window.dispatchEvent(new CustomEvent('parley-studio-versions', { detail: p.id }))
}

function handle(ev: Ev) {
  const s = useStore.getState()
  switch (ev.t) {
    case 'READY': wsStats.ready++; if (typeof ev.s === 'number') lastSeq = ev.s; s.applyReady(ev.d); syncObserved(ev.d.observing ?? []); void loadThemes(); void loadCosmetics(); void loadCustomBadges(); void s.loadNotes(); void s.loadMyThreads(); void s.loadLiveEvents(); void useScheduled.getState().load(); receiveSettings(ev.d.user.client_settings); void registerPush(); void refreshPush(); voice.onReconnect(); studioReconnect(); break
    // The server replayed everything we missed; state is already current, no need to rebuild it.
    case 'RESUMED': wsStats.resumed++; wsStats.replayed += ev.d.replayed; s.setConnected(true); voice.onReconnect(); retryDawSync(); break
    case 'RESYNC': lastSeq = 0; instanceId = null; socket?.close(); break
    case 'PONG': break
    case 'MESSAGE_CREATE': {
      s.addMessage(ev.d.message)
      if (ev.d.message.tts) speakTts(ev.d.message)
      // A new message brings a closed DM back into the list.
      { const dm = s.dms[ev.d.message.channel_id]; if (dm?.closed) s.upsertChannel({ ...dm, closed: false }) }
      const me = s.user?.id
      if (ev.d.message.author.id !== me && s.relationships[ev.d.message.author.id]?.kind !== 'blocked' && !s.user?.ignored_users?.includes(ev.d.message.author.id) && (!ev.d.message.kind || ev.d.message.kind === 'default')) {
        const ch = s.channels[ev.d.message.channel_id] ?? s.dms[ev.d.message.channel_id]
        const dmReq = s.dms[ev.d.message.channel_id]?.request_state
        if (dmReq && dmReq !== 'accepted') break // message requests wait quietly
        if ((ev.d.guild_id && s.observing[ev.d.guild_id]) || s.observing[ev.d.message.channel_id]) break // what I only observe never notifies
        const mentioned = mentionsMe(s, ev.d.message)
        const hidden = document.visibilityState !== 'visible'
        // A community I don't follow stays quiet unless the message mentions me or replies to me.
        const gid = ch?.guild_id ?? ''
        const com = ch ? communityOfChannel(ch, s.channels, s.communities[gid] ?? NO_COMMUNITIES) : null
        const quiet = communitySuppresses(!!com && !(s.communityFollows[gid] ?? NO_FOLLOWS).includes(com.id), mentioned, ev.d.message.referenced?.author.id === me)
        if (!quiet && !streamerHides('notifications') && shouldNotify(effective(s.notifSettings, ch, s.guilds, s.channels), mentioned, ev.d.message, !!ch && ch.guild_id === null)) {
          if (hidden) notifyMessage(ev.d.message, ev.d.guild_id)
          // A sound unless you are looking right at that channel in a focused window.
          if (hidden || !document.hasFocus() || s.activeChannelId !== ev.d.message.channel_id) playSfx(mentioned ? 'mention' : 'message')
          speak(ev.d.message, s.activeChannelId === ev.d.message.channel_id)
        }
      }
      break
    }
    case 'MESSAGE_UPDATE': s.updateMessage(ev.d.message); break
    case 'MESSAGE_DELETE': s.removeMessage(ev.d.channel_id, ev.d.id); break
    case 'MESSAGE_DELETE_BULK': for (const id of ev.d.ids) s.removeMessage(ev.d.channel_id, id); break
    case 'REACTION_ADD': s.applyReaction(ev.d.channel_id, ev.d.message_id, ev.d.emoji, ev.d.user_id, true, !!ev.d.burst); break
    case 'REACTION_REMOVE': s.applyReaction(ev.d.channel_id, ev.d.message_id, ev.d.emoji, ev.d.user_id, false, !!ev.d.burst); break
    case 'BOOKMARK_REMINDER': {
      // A "Remind me" bookmark came due: toast, sound, and a desktop notification when Parley is in the background.
      const m = ev.d.message
      const where = ev.d.guild_id ? `#${ev.d.channel_name}` : t('a DM')
      const body = `${nameIn(s, m.author.id, ev.d.guild_id) || globalName(m.author)}: ${m.content || t('a message')}`.slice(0, 140)
      s.pushToast(t('Reminder ({where}) — {body}', { where, body }))
      playSfx('mention')
      if (document.visibilityState !== 'visible') desktopNotify(t('Reminder from {where}', { where }), body, { icon: m.author.avatar_url, tag: `reminder:${m.id}`, path: `/channels/${ev.d.guild_id ?? '@me'}/${m.channel_id}?message=${m.id}` })
      break
    }
    case 'SCHEDULED_MESSAGE_CREATE': useScheduled.getState().upsert(ev.d); break
    case 'SCHEDULED_MESSAGE_UPDATE': {
      // A scheduled message that couldn't be sent when due stays in the list with the reason; say so once.
      const was = useScheduled.getState().list?.find((x) => x.id === ev.d.id)
      useScheduled.getState().upsert(ev.d)
      if (ev.d.status === 'failed' && was?.status !== 'failed') s.pushToast(t("A scheduled message couldn't be sent: {reason}", { reason: ev.d.error ?? '' }), 'error')
      break
    }
    case 'SCHEDULED_MESSAGE_DELETE': useScheduled.getState().drop(ev.d.id); break
    case 'POLL_UPDATE': s.applyPollUpdate(ev.d.channel_id, ev.d.message_id, ev.d.poll); break
    case 'THREAD_UPDATE': s.upsertThread(ev.d); break
    case 'TYPING_START': if (ev.d.user_id !== s.user?.id) s.setTyping(ev.d.channel_id, ev.d.user_id, ev.d.indicator); break
    case 'PRESENCE_UPDATE': {
      // Friend-online alerts: only on the offline → online edge.
      const cameOnline = ev.d.online && !s.online[ev.d.user_id]
      s.setPresence(ev.d.user_id, ev.d.online, ev.d.platforms ?? [], ev.d.idle)
      if (cameOnline && s.user?.online_alerts?.includes(ev.d.user_id) && s.relationships[ev.d.user_id]?.kind === 'friend') {
        const name = shownName(s.users[ev.d.user_id] ?? s.relationships[ev.d.user_id].user, null, s.notes[ev.d.user_id]?.nickname)
        s.pushToast(t('{name} is now online', { name }))
        if (document.visibilityState !== 'visible') desktopNotify(t('{name} is now online', { name }), '', { icon: s.users[ev.d.user_id]?.avatar_url, tag: `online:${ev.d.user_id}`, path: '/channels/@me' })
      }
      break
    }
    case 'FAMILY_UPDATE': window.dispatchEvent(new Event('parley:family')); break
    case 'ACTIVITY_UPDATE': s.setActivity(ev.d.user_id, ev.d.activity); break
    case 'CALL_ACTIVITY_UPDATE': applyActivityUpdate(ev.d); break
    case 'CALL_ACTIVITY_STATE': dispatchSessionEvent({ t: 'state', id: ev.d.id, data: ev.d.state, user_id: ev.d.user_id }); break
    case 'CALL_ACTIVITY_MESSAGE': dispatchSessionEvent({ t: 'message', id: ev.d.id, data: ev.d.data, user_id: ev.d.user_id }); break
    case 'USER_SETTINGS_UPDATE': if (ev.d.client_settings) receiveSettings(ev.d.client_settings); if (s.user && s.token) s.setAuth(s.token, { ...s.user, ...ev.d } as PrivateUser); break
    case 'AGE_UPDATE': case 'STANDING_UPDATE': s.bumpAge(); break
    case 'USER_UPDATE': s.upsertUser(ev.d); if (ev.d.id === s.user?.id && s.token) s.setAuth(s.token, { ...s.user, ...(ev.d as object) } as PrivateUser); break
    // A server we weren't in yet (joined from any device or link): its welcome screen is owed.
    case 'GUILD_CREATE': if (!s.guilds[ev.d.id] && ev.d.owner_id !== s.user?.id) markJoined(ev.d.id); s.upsertGuild(ev.d); break
    case 'GUILD_UPDATE': s.upsertGuild(ev.d); break
    case 'OBSERVE_START': void loadObserved([ev.d]); break
    case 'OBSERVE_END': dropObserved((ev.d.guild_id ?? ev.d.channel_id)!); break
    case 'GUILD_EMOJIS_UPDATE': s.setGuildEmojis(ev.d.guild_id, ev.d.emojis); break
    case 'INSTANCE_UPDATE': s.setInstance(ev.d); break
    case 'THEMES_UPDATE': setThemes(ev.d.themes); break
    case 'COSMETICS_UPDATE': setCosmetics(ev.d.cosmetics); folderChanged(); break
    case 'BADGES_UPDATE': setCustomBadges(ev.d.badges); break
    case 'SESSION_REVOKED': s.pushToast(ev.d.reason, 'error'); s.logout(); break
    case 'NOTIFICATION_SETTINGS_UPDATE': s.setNotifSetting(ev.d); break
    case 'GUILD_STICKERS_UPDATE': s.setGuildStickers(ev.d.guild_id, ev.d.stickers); break
    case 'GUILD_DELETE':
      // A takedown tells members why their server vanished.
      if (ev.d.reason === 'takedown' && s.guilds[ev.d.id]) s.pushToast(t('{name} was removed for violating the community guidelines.', { name: ev.d.name || s.guilds[ev.d.id].name }), 'error')
      s.removeGuild(ev.d.id); break
    case 'GUILD_MEMBER_ADD': s.upsertMember(ev.d); break
    case 'GUILD_MEMBER_UPDATE': s.upsertMember(ev.d); break
    case 'GUILD_BAN_ADD': s.upsertBan(ev.d); break
    case 'GUILD_BAN_REMOVE': s.removeBan(ev.d.guild_id, ev.d.user_id); break
    case 'ROLE_UPDATE': s.upsertRole(ev.d.role); break
    case 'ROLE_DELETE': s.removeRole(ev.d.guild_id, ev.d.id); break
    case 'ROLES_SYNC': s.setRoles(ev.d.guild_id, ev.d.roles); break
    case 'RELATIONSHIP_ADD': {
      const prev = s.relationships[ev.d.user.id]?.kind
      s.upsertRelationship(ev.d)
      if (ev.d.kind === 'incoming' && prev !== 'incoming' && !s.user?.ignored_users?.includes(ev.d.user.id)) {
        s.pushToast(t('{name} sent you a friend request', { name: shownName(ev.d.user, null, s.notes[ev.d.user.id]?.nickname) }))
        playSfx('message')
        // A desktop notification when Parley isn't in front, like messages.
        if (document.visibilityState !== 'visible') desktopNotify(t('{name} sent you a friend request', { name: shownName(ev.d.user, null, s.notes[ev.d.user.id]?.nickname) }), ev.d.note ?? t('Open Friends to accept it.'), { icon: ev.d.user.avatar_url, tag: `friend:${ev.d.user.id}`, path: '/channels/@me' })
      }
      break
    }
    case 'RELATIONSHIP_REMOVE': s.removeRelationship(ev.d.user_id); break
    case 'GUILD_MEMBER_REMOVE':
      if (ev.d.user_id === s.user?.id) s.removeGuild(ev.d.guild_id)
      else s.removeMember(ev.d.guild_id, ev.d.user_id)
      break
    case 'CHANNEL_CREATE':
    case 'CHANNEL_UPDATE': s.upsertChannel(ev.d); break
    case 'CHANNEL_DELETE': s.removeChannel(ev.d.id); break
    case 'READ_STATE_UPDATE': s.setReadState(ev.d.channel_id, ev.d.last_read_msg); clearChannelNotifications(ev.d.channel_id); break
    case 'READ_RECEIPT': if (ev.d.user_id !== s.user?.id) s.applyReceipt(ev.d.channel_id, ev.d.user_id, ev.d.message_id); break
    case 'VOICE_LISTENED': s.applyListened(ev.d.channel_id, ev.d.message_id, ev.d.attachment_id, ev.d.user_id); break
    case 'AUDIO_PLAYED': s.applyListened(ev.d.channel_id, ev.d.message_id, ev.d.attachment_id, ev.d.user_id, ev.d.plays); break
    case 'VOICE_STATE_UPDATE': {
      // You left a DM call from another device: same as leaving here (no ring for that call any more).
      const before = s.voiceStates[ev.d.user_id]?.channel_id
      if (ev.d.user_id === s.user?.id && before && before !== ev.d.channel_id && s.dms[before]) s.setCallIgnored(before, true)
      voiceSfx(s, ev.d); s.applyVoiceState(ev.d); voice.onVoiceState(ev.d)
      // A call that has ended (nobody left in it) rings again next time.
      const after = useStore.getState()
      for (const cid of Object.keys(after.callIgnored)) if (!Object.values(after.voiceStates).some((v) => v.channel_id === cid)) after.setCallIgnored(cid, false)
      break
    }
    case 'SOUNDBOARD_PLAY': {
      if (s.myVoiceChannelId !== ev.d.channel_id || (ev.d.entrance && !getPrefs().entranceSounds)) break
      const url = ev.d.sound.builtin ? builtinUrl(ev.d.sound.id) : ev.d.sound.url
      if (url) voice.playSound(url, ev.d.sound.volume, ev.d.sound.id)
      break
    }
    case 'SOUNDBOARD_UPDATE': s.setSounds(ev.d.guild_id, ev.d.sounds); break
    case 'EVENT_UPDATE': if (s.events[ev.d.guild_id]) void s.loadEvents(ev.d.guild_id); void s.loadLiveEvents(); break
    case 'EVENT_START': {
      // An event you're interested in has started (a moderator pressed Start). Not if you muted the server or its events.
      if (s.notifSettings[ev.d.guild_id]?.mute_events || mutedTarget(s.notifSettings, ev.d.guild_id)) { void s.loadEvents(ev.d.guild_id); break }
      const where = ev.d.channel_id ? `#${s.channels[ev.d.channel_id]?.name ?? t('voice')}` : ev.d.location
      s.pushToast(where ? t('{name} is happening now in {where}', { name: ev.d.name, where }) : t('{name} is happening now', { name: ev.d.name }))
      try { localStorage.setItem(`parley.reminded.${ev.d.id}`, '1') } catch { /* ignore */ }
      try { if (!isOverlay() && 'Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification(ev.d.name, { body: where ? t('Happening now in {where}', { where }) : t('Happening now') }) } catch { /* ignore */ }
      void s.loadEvents(ev.d.guild_id)
      break
    }
    case 'STUDIO_UPDATE': void s.loadStudio(ev.d.channel_id); window.dispatchEvent(new CustomEvent('parley-studio-takes', { detail: ev.d.channel_id })); break
    case 'STUDIO_SESSION': studio.onSession(ev.d); void s.loadStudio(ev.d.channel_id); break
    case 'STUDIO_TRACK': s.studioTrackSize(ev.d.channel_id, ev.d.track_id, ev.d.size); break
    case 'STUDIO_PROJECT': onDawEdit(ev.d); break
    case 'STUDIO_PRESENCE': onDawPresence(ev.d); break
    case 'STUDIO_COMMENTS': onDawComments(ev.d); break
    case 'STUDIO_VERSIONS': window.dispatchEvent(new CustomEvent('parley-studio-versions', { detail: ev.d.project_id })); break
    case 'STUDIO_TRANSPORT': onDawTransport(ev.d); break
    case 'STUDIO_GATHERING': window.dispatchEvent(new CustomEvent('parley-studio-gathering', { detail: ev.d.channel_id })); break
    case 'STUDIO_PROJECTS': window.dispatchEvent(new CustomEvent('parley-studio-projects', { detail: ev.d.channel_id })); break
    case 'VOICE_SIGNAL': voice.onSignal(ev.d.from, ev.d.channel_id, ev.d.data); break
    case 'VOICE_ERROR': s.pushToast(ev.d.message, 'error'); voice.leave(true); break
    case 'VOICE_MOVE': if (s.myVoiceChannelId) { s.pushToast(t('A moderator moved you to another voice channel')); voice.join(ev.d.channel_id) } break
    case 'CALL_DECLINE': {
      // You declined on another device: stop ringing here too. Someone else declined a call you're in: say so.
      if (ev.d.user_id === s.user?.id) s.setCallIgnored(ev.d.channel_id, true)
      else if (s.myVoiceChannelId === ev.d.channel_id) s.pushToast(t('{name} declined the call', { name: nameIn(s, ev.d.user_id, s.channels[ev.d.channel_id]?.guild_id) || t('They') }))
      break
    }
    case 'COMMUNITY_CREATE': case 'COMMUNITY_UPDATE': s.upsertCommunity(ev.d); break
    case 'COMMUNITY_DELETE': s.removeCommunity(ev.d.guild_id, ev.d.id); break
    case 'COMMUNITY_FOLLOW_UPDATE': s.setCommunityFollow(ev.d.guild_id, ev.d.community_id, ev.d.following); break
    case 'GUILD_CUSTOMIZE_UPDATE': s.setHidden(ev.d.guild_id, ev.d.hidden_channels); break
    case 'THREAD_MEMBER_UPDATE': s.setMyThread(ev.d.thread_id, ev.d.joined); break
    case 'APPLICATION_COMMANDS_UPDATE': s.clearAppCommands(); break
    case 'DIRECTORY_UPDATE': s.bumpDirectory(ev.d.channel_id); break
    case 'INTERACTION_FAILED': s.pushToast(t("{app} didn't respond to {command}.", { app: ev.d.application, command: ev.d.label ?? `/${ev.d.name}` }), 'error'); break
    case 'INTERACTION_MODAL': s.openModal({ kind: 'appModal', interactionId: ev.d.interaction_id, modal: ev.d.modal }); break
    case 'APPEAL_UPDATE': s.pushToast(ev.d.status === 'accepted' ? t('Your appeal to {guild} was accepted: you can rejoin with an invite.', { guild: ev.d.guild_name }) : ev.d.reason ? t('Your appeal to {guild} was denied: {reason}', { guild: ev.d.guild_name, reason: ev.d.reason }) : t('Your appeal to {guild} was denied.', { guild: ev.d.guild_name }), ev.d.status === 'accepted' ? undefined : 'error'); break
    case 'APPLICATION_UPDATE': { const name = s.guilds[ev.d.guild_id]?.name ?? t('the server'); s.pushToast(ev.d.status === 'approved' ? t('Your application to {name} was approved. Welcome!', { name }) : ev.d.reason ? t('Your application to {name} was rejected: {reason}', { name, reason: ev.d.reason }) : t('Your application to {name} was rejected.', { name }), ev.d.status === 'approved' ? undefined : 'error'); break }
    case 'CALL_RING': s.setCallIgnored(ev.d.channel_id, false); break
    case 'MEMBER_WARNING': if (!s.modal) s.openModal({ kind: 'warning', guildName: ev.d.guild_name, reason: ev.d.reason }); else s.pushToast(t('Warning from {guild}: {reason}', { guild: ev.d.guild_name, reason: ev.d.reason }), 'error'); break
    case 'VOICE_REACTION': if (s.myVoiceChannelId === ev.d.channel_id) emitCallReaction(ev.d.user_id, ev.d.emoji); break
    case 'CALL_CAPTION': if (s.myVoiceChannelId === ev.d.channel_id) pushCaption(ev.d.user_id, ev.d.text); break
    // Not from someone you block or ignore, nor into a channel you muted (the server checks this too).
    case 'VOICE_INVITE': if (!shunned(s, ev.d.from.id) && !silencedFor(s, ev.d.channel_id)) { s.setVoiceInvite(ev.d); playSfx('invite_speak') } break
    case 'VOICE_DISCONNECT': if (s.myVoiceChannelId) { s.pushToast(t('A moderator disconnected you from voice')); voice.leave(true) } break
  }
}

/** Join/leave sounds for other people entering or leaving the call you are in; a chime when a stage moderator lifts you up. */
function voiceSfx(s: ReturnType<typeof useStore.getState>, v: VoiceState) {
  const me = s.user?.id
  const mine = s.myVoiceChannelId
  if (!me || !mine) return
  const was = s.voiceStates[v.user_id]
  if (v.user_id === me) {
    if (was?.suppress && !v.suppress && v.channel_id === mine && s.channels[mine]?.kind === 'stage') playSfx('invite_speak')
    return
  }
  if (v.channel_id === mine && was?.channel_id === mine && v.self_video && !was.self_video) playSfx('camera_on')
  if (v.channel_id === mine && (was?.channel_id ?? null) !== mine) playSfx('user_join')
  else if (was?.channel_id === mine && v.channel_id !== mine) playSfx('user_leave')
}

/** Text-to-speech notifications: never / only the channel you are looking at / all. */
/** /tts messages: read aloud to people looking at that channel (unless they turned it off or are deafened). */
function speakTts(m: Message) {
  const s = useStore.getState()
  if (!getPrefs().ttsPlayback || s.selfDeaf || s.activeChannelId !== m.channel_id || document.visibilityState !== 'visible' || s.user?.ignored_users?.includes(m.author.id)) return
  const text = `${nameIn(s, m.author.id, s.channels[m.channel_id]?.guild_id) || globalName(m.author)} says ${m.content.slice(0, 300)}`
  ;(window.__parleyTts ??= []).push(text)
  try { if (!isOverlay() && 'speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(text); u.rate = getPrefs().ttsRate; speechSynthesis.speak(u) } } catch { /* ignore */ }
}

function speak(m: Message, current: boolean) {
  const mode = getNotifPrefs().tts
  if (mode === 'never' || (mode === 'current' && !current) || useStore.getState().selfDeaf) return
  const s = useStore.getState()
  const text = `${nameIn(s, m.author.id, s.channels[m.channel_id]?.guild_id) || globalName(m.author)} said ${m.content ? m.content.slice(0, 200) : 'sent an attachment'}`
  ;(window.__parleyTts ??= []).push(text)
  try { if (!isOverlay() && 'speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(text); u.rate = getPrefs().ttsRate; speechSynthesis.speak(u) } } catch { /* ignore */ }
}

// Activity pings: tell the server we are at the keyboard (at most once a minute) so push notifications wait for the
// inactive timeout instead of firing while we are reading, and so the server can show us idle by itself once they
// stop (our own timers may not run in a hidden window). `force`: input seen outside the window (the desktop app).
let lastActivity = 0
function activity(force?: boolean) {
  if (force !== true && document.visibilityState !== 'visible') return
  const now = Date.now()
  if (now - lastActivity < Math.min(60_000, wsStats.idleAfter / 3)) return
  if (sendOp({ op: 'activity' })) lastActivity = now
}
if (typeof window !== 'undefined') {
  for (const ev of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart', 'focus']) window.addEventListener(ev, () => activity(), { passive: true })
  document.addEventListener('visibilitychange', () => activity())
}

// Automatic idle: this client reports the user away after a stretch with no input, or as soon as the mobile app goes
// to the background (it may keep its connection there). The server shows them Idle once every device is away, and a
// status they picked (Idle, Do Not Disturb, Invisible) always wins over this.
let lastInput = Date.now()
let reportedIdle = false
function isAway(): boolean {
  if (useStore.getState().myVoiceChannelId) return false // listening in a call counts as being here
  if (isNative() && document.visibilityState !== 'visible') return true
  return Date.now() - lastInput >= wsStats.idleAfter
}
function checkIdle() {
  const away = isAway()
  if (away !== reportedIdle && sendOp({ op: 'idle', idle: away })) reportedIdle = away
}
function onInput() {
  const back = Date.now() - lastInput >= wsStats.idleAfter
  lastInput = Date.now()
  if (reportedIdle) checkIdle()
  // Back after being away: what is on screen now counts as read (see ChatPane).
  if (back) window.dispatchEvent(new Event('parley:present'))
}

/** Whether the user is looking at this window: shown, focused (the phone apps' web views always are while in front)
 *  and not away. What decides whether new messages on screen count as read. */
export function isLooking(): boolean {
  if (document.visibilityState !== 'visible') return false
  if (!isNative() && !document.hasFocus()) return false
  return Date.now() - lastInput < wsStats.idleAfter
}

// The desktop app sees input anywhere on the computer: someone working in another app is here, and someone who left
// the computer is away even with Parley in front.
if (typeof window !== 'undefined' && desktopBridge() && !isOverlay()) {
  setInterval(() => {
    void desktop.inputIdle().then((secs) => {
      if (secs === null) return
      if (secs < 20) { onInput(); activity(true) }
    })
  }, 15_000)
}
if (typeof window !== 'undefined') {
  for (const ev of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart', 'focus']) window.addEventListener(ev, onInput, { passive: true })
  // Phone browsers suspend a hidden tab's mic and audio: pick a call back up when it's shown again.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { onInput(); void voice.resumeAfterBackground() } else checkIdle() })
  setInterval(checkIdle, 15_000)
}


setInterval(() => useStore.getState().pruneTyping(), 2000)

declare global { interface Window { __parleyWs?: typeof wsStats; __parleyTts?: string[] } }
if (typeof window !== 'undefined') window.__parleyWs = wsStats

/** READY lists what this admin is still observing: drop the rest, load those. */
function syncObserved(list: Observation[]) {
  const live = new Set(list.map(observationId))
  for (const g of Object.keys(useStore.getState().observing)) if (!live.has(g)) useStore.getState().setObserving(g, null)
  void loadObserved(list)
}
