import { STORAGE_PREFIX } from './lib/brand'
import type { AppCommand } from './lib/commands'
import type { Incoming } from './lib/shareIn'
import { getNotifPrefs } from './lib/notifPrefs'
import { create } from 'zustand'
import { IDLE as CALL_IDLE, type CallState } from './lib/callState'
import { api, getToken, setToken } from './lib/api'
import { forgetToken, rememberAccount } from './lib/accounts'
import { loadSettings, saveSettings, type VoiceSettings } from './lib/settings'
import type { Anchor } from './lib/anchor'

/** Most messages kept (and rendered: the list shows every one) per channel; beyond this the list is a window that
 *  pages in either direction, dropping the side the reader is moving away from. */
const MAX_LOADED = 200
let localSeq = Date.now()
/** Undelivered rows survive channel switches, reconnects and reloads: they live in localStorage until Retry succeeds, Delete or Dismiss. */
const localKey = (uid: string) => `parley.undelivered.${uid}`
const readLocal = (uid: string): Record<string, Message[]> => { try { return JSON.parse(localStorage.getItem(localKey(uid)) ?? '{}') } catch { return {} } }
const writeLocal = (uid: string, channelId: string, rows: Message[]) => {
  try {
    const all = readLocal(uid)
    if (rows.length) all[channelId] = rows; else delete all[channelId]
    localStorage.setItem(localKey(uid), JSON.stringify(all))
  } catch { /* storage unavailable */ }
}
/** The in-app "system app" that explains undelivered messages: a friendly frog. */
const FROG = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="#57c26b"/><circle cx="20" cy="22" r="9" fill="#57c26b" stroke="#3f9a52" stroke-width="2"/><circle cx="44" cy="22" r="9" fill="#57c26b" stroke="#3f9a52" stroke-width="2"/><circle cx="20" cy="22" r="6" fill="#fff"/><circle cx="44" cy="22" r="6" fill="#fff"/><circle cx="21.5" cy="23" r="3" fill="#1f2937"/><circle cx="45.5" cy="23" r="3" fill="#1f2937"/><circle cx="22.5" cy="21.5" r="1" fill="#fff"/><circle cx="46.5" cy="21.5" r="1" fill="#fff"/><path d="M18 40q14 12 28 0" fill="none" stroke="#1f2937" stroke-width="3" stroke-linecap="round"/><circle cx="14" cy="36" r="3.5" fill="#f28ba8" opacity="0.8"/><circle cx="50" cy="36" r="3.5" fill="#f28ba8" opacity="0.8"/></svg>`)
export const RIBBIT = { id: 'ribbit', username: 'ribbit', display_name: 'Ribbit', avatar_url: FROG, bio: '', status: '', created_at: new Date(0).toISOString(), banner_url: null, theme_primary: null, theme_accent: null, pronouns: '', name_primary: null } as unknown as User
import { NO_COMMUNITIES, NO_FOLLOWS, unfollowedCategoryIds } from './lib/communities'
import type { Activity, Attachment, Poll, ThreadInfo, TypingIndicator } from './lib/types'
import type { Ban, Channel, CommunitySlim, DmChannel, Draft, Emoji, Guild, GuildEvent, LayoutItem, Member, Message, PeerStatus, PrivateUser, ReadState, Relationship, RemoteMedia, Role, Sound, Sticker, StudioSession, User, UserNote, VoiceState } from './lib/types'
import { reconcile } from './lib/layout'
import { effective, mutedTarget, type NotifSetting } from './lib/notify'
import { bor, channelPerms, guildPerms, P } from './lib/perms'
import { t } from './lib/i18n'

/** A picture in the image viewer's gallery (the pictures of one message). */
export interface GalleryItem { url: string; name: string; alt?: string }

export type ModalKind =
  | { kind: 'createGuild' }
  | { kind: 'joinGuild'; code?: string }
  | { kind: 'createChannel'; guildId: string; parentId?: string | null; /** Stay on the current page instead of opening the new channel. */ stay?: boolean; /** Start on the Community type (needs server-level Manage Channels). */ initialKind?: 'community' }
  | { kind: 'invite'; guildId: string; channelId?: string }
  | { kind: 'guildSettings'; guildId: string; tab?: 'overview' | 'tag' | 'welcome' | 'onboarding' | 'roles' | 'members' | 'invites' | 'bans' | 'emoji' | 'stickers' | 'discovery' | 'audit' }
  | { kind: 'channelSettings'; channelId: string; tab?: 'overview' | 'permissions' | 'integrations' }
  | { kind: 'userSettings'; tab?: 'account' | 'profile' | 'voice' | 'appearance' | 'keybinds' | 'connections' | 'family' | 'applications' }
  | { kind: 'shortcuts' }
  | { kind: 'quickSwitcher' }
  | { kind: 'nickname'; guildId: string; userId: string }
  | { kind: 'reactions'; channelId: string; messageId: string }
  | { kind: 'welcome'; guildId: string }
  | { kind: 'leaveGroups' }
  | { kind: 'safetyCenter' }
  | { kind: 'guildNotifications'; guildId: string }
  | { kind: 'browseChannels'; guildId: string; tab?: 'channels' | 'roles' }
  | { kind: 'browseCommunities'; guildId: string }
  | { kind: 'onboarding'; guildId: string }
  | { kind: 'followChannel'; channelId: string }
  | { kind: 'serverProfile'; guildId: string }
  | { kind: 'application'; guildId: string }
  | { kind: 'activity'; guildId: string }
  | { kind: 'appModal'; interactionId: string; modal: import('./components/modals/AppModal').AppForm }
  | { kind: 'altText'; message: Message }
  | { kind: 'newDm' }
  | { kind: 'profile'; userId: string; anchor?: Anchor; tab?: 'activity' | 'roles' | 'friends' | 'servers' | 'wishlist' | 'games' | 'reviews'; /** Full profile with the cursor in your note. */ note?: boolean }
  | { kind: 'image'; url: string; name: string; items?: GalleryItem[]; index?: number }
  | { kind: 'confirm'; title: string; body: string; action: () => Promise<void> | void; danger?: boolean; confirmLabel?: string; /** Offer "Don't ask again", saved under this key. */ dontAskKey?: string }
  | { kind: 'ban'; guildId: string; userId: string }
  | { kind: 'kick'; guildId: string; userId: string }
  | { kind: 'modView'; guildId: string; userId: string }
  | { kind: 'warning'; guildName: string; reason: string }
  | { kind: 'timeout'; guildId: string; userId: string }
  | { kind: 'editHistory'; channelId: string; messageId: string }
  | { kind: 'report'; messageId?: string; userId: string; name: string; guildId?: string | null; server?: boolean }
  | { kind: 'createPoll'; channelId: string }
  | { kind: 'claimGuest' }
  | { kind: 'scheduleMessage'; channelId: string; content: string; sendAt?: string; files?: number; editing?: boolean; action: (content: string, sendAt: Date) => Promise<void> }
  | { kind: 'editCategory'; channelId: string }
  | { kind: 'createThread'; channelId: string; messageId?: string; suggested?: string }
  | { kind: 'newPost'; channelId: string }
  | { kind: 'transferOwnership'; guildId: string; userId?: string }
  | { kind: 'deleteServer'; guildId: string }
  | { kind: 'rules'; guildId: string }
  | { kind: 'events'; guildId: string }
  | { kind: 'customStatus' }
  | { kind: 'whatsNew' }
  | { kind: 'editProfile' }
  | { kind: 'forward'; message: Message }
  | { kind: 'shareTo'; share: Incoming }
  | { kind: 'groupMembers'; channelId?: string; userIds?: string[] }
  | { kind: 'folderSettings'; folderId: string }
  | { kind: 'guildPrivacy'; guildId: string }
  | { kind: 'leaveLink'; url: string; text?: string }

export interface ReadyPayload {
  user: PrivateUser
  guilds: Guild[]
  channels: Channel[]
  roles: Role[]
  emojis?: Emoji[]
  stickers?: Sticker[]
  bookmarks?: string[]
  guild_layout?: LayoutItem[]
  mention_counts?: { channel_id: string; count: number }[]
  notification_settings?: NotifSetting[]
  me_members: Member[]
  dm_channels: DmChannel[]
  relationships?: Relationship[]
  online: string[]
  platforms?: Record<string, string[]>
  /** Online users who are away on every device (shown as Idle unless they picked a status). */
  idle?: string[]
  activities?: Record<string, Activity>
  read_states: ReadState[]
  last_message_ids: { channel_id: string; message_id: string }[]
  hidden_channels?: { guild_id: string; channel_ids: string[] }[]
  communities?: CommunitySlim[]
  community_follows?: { guild_id: string; community_ids: string[] }[]
  voice_states: VoiceState[]
  ice_servers: RTCIceServer[]
  /** Servers, DMs and group chats this instance admin is viewing read-only without being a member (lib/observe.ts). */
  observing?: { guild_id?: string; channel_id?: string; expires_at: string }[]
}

interface State {
  token: string | null
  user: PrivateUser | null
  ready: boolean
  connected: boolean

  guilds: Record<string, Guild>
  guildOrder: string[]
  /** The server bar: ordering and folders, per user, saved server-side. Always reconciled with `guildOrder`. */
  guildLayout: LayoutItem[]
  channels: Record<string, Channel>
  dms: Record<string, DmChannel>
  /** Friends, pending requests and blocks keyed by the other user's id. */
  relationships: Record<string, Relationship>
  /** Your friend nicknames and private notes, by user id. */
  notes: Record<string, UserNote>
  loadNotes: () => Promise<void>
  setNote: (userId: string, patch: { nickname?: string; note?: string }) => Promise<void>
  members: Record<string, Record<string, Member>>
  membersLoaded: Record<string, true>
  /** guildId -> userId -> ban (loaded on demand for moderators) */
  bans: Record<string, Record<string, Ban>>
  bansLoaded: Record<string, true>
  /** guildId -> roleId -> role */
  roles: Record<string, Record<string, Role>>
  /** Custom emoji and stickers per server, sorted by name. */
  emojis: Record<string, Emoji[]>
  stickers: Record<string, Sticker[]>
  /** Soundboard per server, loaded on demand (voice view / settings) and kept fresh by SOUNDBOARD_UPDATE. */
  sounds: Record<string, Sound[]>
  /** Scheduled events per server (upcoming + ongoing), loaded on demand and refreshed on EVENT_UPDATE. */
  events: Record<string, GuildEvent[]>
  /** Events running right now in any of my servers, by server (the live badge on server icons). */
  liveEvents: Record<string, GuildEvent[]>
  loadLiveEvents: () => Promise<void>
  loadEvents: (guildId: string) => Promise<void>
  /** Recording Studio sessions per studio channel; refreshed on STUDIO_UPDATE / STUDIO_SESSION. */
  studio: Record<string, StudioSession[]>
  loadStudio: (channelId: string) => Promise<void>
  /** A band member's take grew (STUDIO_TRACK while recording). */
  studioTrackSize: (channelId: string, trackId: string, size: number) => void
  setSounds: (guildId: string, sounds: Sound[]) => void
  loadSounds: (guildId: string) => Promise<void>
  /** Message ids the user has bookmarked. */
  bookmarks: Record<string, true>
  /** Someone asked you to join their voice channel (banner until joined or dismissed). */
  voiceInvite: VoiceInvite | null
  /** DM calls whose ring you declined or ignored (on any of your devices), until someone rings you again. */
  callIgnored: Record<string, true>
  /** View Server as Role: permissions in this server are worked out as if you only had these roles. */
  viewAs: { guildId: string; roleIds: string[] } | null
  /** Threads you've joined (shown under their channel in the list while active). */
  myThreads: Record<string, true>
  /** Per server: channels you hid from your list (Browse Channels) and whether you've done onboarding. */
  customize: Record<string, { hidden: string[]; onboarded: boolean }>
  /** Channels hidden from my list, per server, known from the start (customize only once a server is opened). */
  hiddenChannels: Record<string, string[]>
  /** Communities (named groups of channels, each backed by a category) per server, and the ones I follow in follow order. */
  communities: Record<string, CommunitySlim[]>
  communityFollows: Record<string, string[]>
  upsertCommunity: (c: CommunitySlim) => void
  removeCommunity: (guildId: string, id: string) => void
  setCommunityFollow: (guildId: string, id: string, following: boolean) => void
  followCommunity: (guildId: string, slug: string, following: boolean) => Promise<boolean>
  /** App commands usable in a channel (from the bots there); cleared when an app changes its commands. */
  appCommands: Record<string, AppCommand[]>
  /** Bumped when a directory channel's list changes (DIRECTORY_UPDATE), to refetch it. */
  directoryVersion: Record<string, number>
  bumpDirectory: (channelId: string) => void
  loadAppCommands: (channelId: string) => Promise<void>
  clearAppCommands: () => void
  loadCustomize: (guildId: string) => Promise<void>
  setHidden: (guildId: string, hidden: string[]) => void
  setMyThread: (id: string, on: boolean) => void
  loadMyThreads: () => Promise<void>
  setViewAs: (v: { guildId: string; roleIds: string[] } | null) => void
  setCallIgnored: (channelId: string, on: boolean) => void
  setVoiceInvite: (v: VoiceInvite | null) => void
  /** Unread messages per channel that mention me (direct, role or @everyone). */
  mentionCounts: Record<string, number>
  /** Per-server / per-channel notification settings, keyed by target id. */
  notifSettings: Record<string, NotifSetting>
  messages: Record<string, Message[]>
  hasMore: Record<string, boolean>
  /** True while a channel shows a window from the past (after a jump); newer pages load on scroll-down and live messages wait until Jump to Present. */
  hasNewer: Record<string, boolean>
  /** Replace the channel's list with a window around a message id (or a uuid v7 built from a date). */
  loadAround: (channelId: string, anchor: string) => Promise<void>
  loadNewer: (channelId: string) => Promise<void>
  loadLatest: (channelId: string) => Promise<void>
  loadingMessages: Record<string, boolean>
  /** The last request for a channel's messages failed: the list says so in place, with Try again. */
  messageLoadError: Record<string, boolean>
  online: Record<string, true>
  /** Platforms each online user has a connection on: web / desktop / mobile / vr. */
  platforms: Record<string, string[]>
  /** Online users away on every device: no input for a while, or the mobile app in the background. */
  idle: Record<string, true>
  /** What online users are doing (listening to Spotify). */
  activities: Record<string, Activity>
  setActivity: (userId: string, activity: Activity | null) => void
  users: Record<string, User>
  typing: Record<string, Record<string, number>>
  /** Each typist's custom indicator, as last sent with their TYPING_START. */
  typingStyles: Record<string, TypingIndicator | undefined>
  readStates: Record<string, string | null>
  lastMessageId: Record<string, string>
  activeChannelId: string | null
  /** A message the composer asked to open for editing (Up arrow in an empty box); the message clears it. */
  editTarget: string | null
  /** How many READY payloads this session has applied; bumps on every full (re)connect. */
  readyCount: number
  /** Mobile only: which pane is on screen. */
  mobilePane: 'nav' | 'content'
  /** Member list visible (desktop sidebar / mobile overlay). */
  membersOpen: boolean
  /** DM view: the recipient's profile panel on the right (desktop). */
  dmProfileOpen: boolean
  /** Bumped when the server says this account's age standing changed (lib/age re-reads it). */
  ageTick: number
  bumpAge: () => void
  // voice
  voiceStates: Record<string, VoiceState>
  /** Servers, DMs and group chats I'm observing as an instance admin (not a member): guild or channel id -> when the session runs out. */
  observing: Record<string, string>
  setObserving: (guildId: string, expiresAt: string | null) => void
  mergeVoiceStates: (list: VoiceState[]) => void
  iceServers: RTCIceServer[]
  myVoiceChannelId: string | null
  voiceConnecting: boolean
  /** The call's connection as the member should see it (lib/callState.ts): connecting, connected, reconnecting, failed. */
  callStatus: CallState
  /** The microphone went away mid-call (unplugged, taken by the system) and no other could be opened. */
  micLost: boolean
  /** An audio device that appeared during a call, offered once: switch to it or not. */
  deviceOffer: DeviceOffer | null
  selfMute: boolean
  selfDeaf: boolean
  speaking: Record<string, true>
  peerStatus: Record<string, PeerStatus>
  localCamera: MediaStream | null
  localScreen: MediaStream | null
  remoteMedia: Record<string, RemoteMedia>
  /** Screen shares you clicked Watch Stream on, by streamer; cleared when they stop or you leave the call. */
  watching: Record<string, true>
  /** The end-to-end encrypted call you're in: its safety code and whose keys you hold. null when not encrypted. */
  callE2ee: { code: string; keyed: string[] } | null
  voiceSettings: VoiceSettings
  /** Local mic level in dBFS (-100..0), published while the mic is open. */
  inputLevel: number
  /** Whether the input gate is currently open (voice detected / PTT held). */
  transmitting: boolean
  pttHeld: boolean
  modal: ModalKind | null
  /** Phones: the message whose action bar a tap opened (only one at a time). */
  tappedMessage: string | null
  /** Instance-wide settings from GET /instance (registration, announcement banner). */
  instance: { registration_enabled: boolean; announcement: string; require_email_verification?: boolean; mail_enabled?: boolean; unverified_read_only?: boolean; captcha_provider?: string; captcha_site_key?: string; voice_mode?: 'mesh' | 'sfu'; livekit_url?: string; transcription?: boolean; translation?: boolean; summaries?: boolean; app_url?: string; oauth_available?: string[]; max_upload_bytes?: number; version?: string; guests?: boolean; turn?: boolean }
  toast: { id: number; text: string; kind: 'info' | 'error'; action?: ToastAction }[]

  // auth
  setAuth: (token: string, user: PrivateUser) => void
  logout: () => void
  // ws lifecycle
  applyReady: (r: ReadyPayload) => void
  setConnected: (c: boolean) => void
  // mutations
  upsertGuild: (g: Guild & { channels?: Channel[]; roles?: Role[]; emojis?: Emoji[]; stickers?: Sticker[]; communities?: CommunitySlim[]; community_follows?: string[] }) => void
  setGuildEmojis: (guildId: string, emojis: Emoji[]) => void
  setGuildStickers: (guildId: string, stickers: Sticker[]) => void
  setBookmark: (messageId: string, on: boolean) => void
  /** Replace the server bar layout; `save` also PUTs it to the server. */
  setGuildLayout: (items: LayoutItem[], save?: boolean) => void
  setInstance: (i: { registration_enabled: boolean; announcement: string; require_email_verification?: boolean; mail_enabled?: boolean; unverified_read_only?: boolean; captcha_provider?: string; captcha_site_key?: string; voice_mode?: 'mesh' | 'sfu'; livekit_url?: string; transcription?: boolean; app_url?: string }) => void
  setNotifSetting: (s: NotifSetting & { deleted?: boolean }) => void
  /** PUT a notification setting (level / mute / suppress) for a server, channel or DM. */
  updateNotif: (target: string, body: { level?: string; mute_minutes?: number; unmute?: boolean; suppress_everyone?: boolean; suppress_roles?: boolean }) => Promise<void>
  upsertRelationship: (r: Relationship) => void
  removeRelationship: (userId: string) => void
  upsertRole: (r: Role) => void
  removeRole: (guildId: string, roleId: string) => void
  setRoles: (guildId: string, roles: Role[]) => void
  removeGuild: (id: string) => void
  upsertChannel: (c: Channel | DmChannel) => void
  removeChannel: (id: string) => void
  setMembers: (guildId: string, m: Member[]) => void
  upsertMember: (m: Member) => void
  removeMember: (guildId: string, userId: string) => void
  setBans: (guildId: string, bans: Ban[]) => void
  upsertBan: (b: Ban) => void
  removeBan: (guildId: string, userId: string) => void
  addMessage: (m: Message) => void
  updateMessage: (m: Message) => void
  removeMessage: (channelId: string, id: string) => void
  prependMessages: (channelId: string, ms: Message[], hasMore: boolean) => void
  setLoadingMessages: (channelId: string, v: boolean) => void
  applyReaction: (channelId: string, messageId: string, emoji: string, userId: string, add: boolean, burst?: boolean) => void
  /** Merge a POLL_UPDATE (counts/closed) while keeping this viewer's own `me` flags. */
  applyPollUpdate: (channelId: string, messageId: string, poll: Poll) => void
  sendPoll: (channelId: string, poll: { question: string; options: string[]; emojis?: (string | null)[]; multi: boolean; duration_hours: number | null }) => Promise<void>
  setPresence: (userId: string, online: boolean, platforms?: string[], idle?: boolean) => void
  upsertUser: (u: User) => void
  setTyping: (channelId: string, userId: string, indicator?: TypingIndicator) => void
  pruneTyping: () => void
  setReadState: (channelId: string, msgId: string | null) => void
  /** channel -> other user -> newest message they have read (read receipts). */
  receipts: Record<string, Record<string, string>>
  setReceipts: (channelId: string, list: { user_id: string; message_id: string }[]) => void
  applyReceipt: (channelId: string, userId: string, messageId: string) => void
  /** Someone listened to a voice message or played an audio file: add them to the attachment's listened_by (and set its play count). */
  applyListened: (channelId: string, messageId: string, attachmentId: string, userId: string, plays?: number) => void
  /** The server refused to deliver a DM: keep it in the list in red with a Ribbit notice under it. */
  failDelivery: (channelId: string, draft: Draft) => void
  /** Send a failed message again; on success it becomes a real message and the notice goes away. */
  retryLocal: (channelId: string, id: string) => Promise<void>
  /** Remove a failed message (and its notice) or just a notice. */
  discardLocal: (channelId: string, id: string) => void
  /** Load older pages (up to 60) until `messageId` is in the list (jumping to pins, bookmarks, search hits, reply originals). Returns whether it is loaded. */
  loadUntil: (channelId: string, messageId: string) => Promise<boolean>
  setActiveChannel: (id: string | null) => void
  setEditTarget: (id: string | null) => void
  setMobilePane: (p: 'nav' | 'content') => void
  setMembersOpen: (open: boolean) => void
  setDmProfileOpen: (open: boolean) => void
  applyVoiceState: (v: VoiceState) => void
  setMyVoice: (channelId: string | null, connecting?: boolean) => void
  setSelfVoiceFlags: (mute: boolean, deaf: boolean) => void
  setCallStatus: (callStatus: CallState) => void
  setMicLost: (micLost: boolean) => void
  setDeviceOffer: (deviceOffer: DeviceOffer | null) => void
  setSpeaking: (userId: string, on: boolean) => void
  setPeerStatus: (userId: string, status: PeerStatus | null) => void
  setLocalMedia: (m: { camera?: MediaStream | null; screen?: MediaStream | null }) => void
  setRemoteMedia: (userId: string, kind: 'camera' | 'screen', stream: MediaStream | null) => void
  setWatching: (userId: string, on: boolean) => void
  setCallE2ee: (v: { code: string; keyed: string[] } | null) => void
  updateVoiceSettings: (patch: Partial<VoiceSettings>) => void
  setInputLevel: (level: number, transmitting: boolean) => void
  setPttHeld: (held: boolean) => void
  /** Which noise suppression the mic is actually running (Enhanced falls back to standard where RNNoise can't run). */
  noiseEngine: 'enhanced' | 'standard' | 'off'
  setNoiseEngine: (e: 'enhanced' | 'standard' | 'off') => void
  openModal: (m: ModalKind) => void
  /** Thread shown in the side panel (a channel of kind 'thread'), or null. */
  openThread: string | null
  setOpenThread: (id: string | null) => void
  /** Thread metadata by id (from THREAD_UPDATE / list loads). */
  threads: Record<string, ThreadInfo>
  upsertThread: (t: ThreadInfo) => void
  closeModal: () => void
  setTappedMessage: (id: string | null) => void
  pushToast: (text: string, kind?: 'info' | 'error', action?: ToastAction) => void
  dismissToast: (id: number) => void

  // async actions
  loadMessages: (channelId: string, before?: string) => Promise<void>
  loadMembers: (guildId: string) => Promise<void>
  loadBans: (guildId: string) => Promise<void>
  sendMessage: (channelId: string, content: string, replyTo?: string | null, attachmentIds?: string[], stickerId?: string | null, descriptions?: Record<string, string>, opts?: { tts?: boolean; statusReply?: { user_id: string; reaction?: boolean } }) => Promise<void>
  markRead: (channelId: string) => Promise<void>
}

let toastSeq = 1
/** A button on a toast ("Show in folder"); the toast closes when it is pressed. */
/** A newly plugged-in audio device: its name, and the input and output it brings (either may be missing). */
export interface DeviceOffer { groupId: string; label: string; inputId: string | null; outputId: string | null }
export interface ToastAction { label: string; run: () => void }

/** On first load, land on the content pane only if the URL already points at a channel. */
function initialPane(): 'nav' | 'content' {
  if (typeof window === 'undefined') return 'nav'
  return /^\/channels\/[^/]+\/[^/]+/.test(window.location.pathname) ? 'content' : 'nav'
}

export const useStore = create<State>((set, get) => ({
  token: getToken(),
  user: null,
  ready: false,
  connected: false,
  guilds: {},
  guildOrder: [],
  guildLayout: [],
  instance: { registration_enabled: true, announcement: '' },
  channels: {},
  dms: {},
  relationships: {},
  notes: {},
  loadNotes: async () => { try { const list = await api.get<UserNote[]>('/users/@me/notes'); set({ notes: Object.fromEntries(list.map((n) => [n.user_id, n])) }) } catch { /* keep what we have */ } },
  setNote: async (userId, patch) => { const n = await api.put<UserNote>(`/users/@me/notes/${userId}`, patch); set((s) => { const notes = { ...s.notes }; if (n.nickname || n.note) notes[userId] = n; else delete notes[userId]; return { notes } }) },
  members: {},
  membersLoaded: {},
  bans: {},
  bansLoaded: {},
  roles: {},
  emojis: {},
  stickers: {},
  bookmarks: {},
  voiceInvite: null,
  callIgnored: {},
  viewAs: null,
  myThreads: {},
  customize: {},
  hiddenChannels: {},
  communities: {},
  communityFollows: {},
  upsertCommunity: (c) => set((s) => { const list = s.communities[c.guild_id] ?? []; const i = list.findIndex((x) => x.id === c.id); return { communities: { ...s.communities, [c.guild_id]: i < 0 ? [...list, c] : list.map((x) => (x.id === c.id ? c : x)) } } }),
  removeCommunity: (guildId, id) => set((s) => ({ communities: { ...s.communities, [guildId]: (s.communities[guildId] ?? []).filter((x) => x.id !== id) }, communityFollows: { ...s.communityFollows, [guildId]: (s.communityFollows[guildId] ?? []).filter((x) => x !== id) } })),
  setCommunityFollow: (guildId, id, following) => set((s) => { const cur = (s.communityFollows[guildId] ?? []).filter((x) => x !== id); return { communityFollows: { ...s.communityFollows, [guildId]: following ? [...cur, id] : cur } } }),
  followCommunity: async (guildId, slug, following) => {
    const c = get().communities[guildId]?.find((x) => x.slug === slug)
    const before = get().communityFollows[guildId]
    if (c) get().setCommunityFollow(guildId, c.id, following)
    try {
      if (following) await api.put(`/guilds/${guildId}/communities/${slug}/follow`, {}); else await api.delete(`/guilds/${guildId}/communities/${slug}/follow`)
      return true
    } catch (e) {
      // Put the saved list back as it was, so the community keeps its place in the follow order.
      if (c) set((s) => ({ communityFollows: { ...s.communityFollows, [guildId]: before ?? [] } }))
      get().pushToast((e as Error).message, 'error')
      return false
    }
  },
  appCommands: {},
  directoryVersion: {},
  bumpDirectory: (channelId) => set((s) => ({ directoryVersion: { ...s.directoryVersion, [channelId]: (s.directoryVersion[channelId] ?? 0) + 1 } })),
  loadAppCommands: async (channelId) => { try { const list = await api.get<AppCommand[]>(`/channels/${channelId}/commands`); set((s) => ({ appCommands: { ...s.appCommands, [channelId]: list } })) } catch { /* ignore */ } },
  clearAppCommands: () => set({ appCommands: {} }),
  loadCustomize: async (guildId) => { try { const r = await api.get<{ hidden_channels: string[]; onboarded: boolean }>(`/guilds/${guildId}/me/customize`); set((s) => ({ customize: { ...s.customize, [guildId]: { hidden: r.hidden_channels, onboarded: r.onboarded } }, hiddenChannels: { ...s.hiddenChannels, [guildId]: r.hidden_channels } })) } catch { /* ignore */ } },
  setHidden: (guildId, hidden) => set((s) => ({ customize: { ...s.customize, [guildId]: { onboarded: s.customize[guildId]?.onboarded ?? true, hidden } }, hiddenChannels: { ...s.hiddenChannels, [guildId]: hidden } })),
  setMyThread: (id, on) => set((s) => { const myThreads = { ...s.myThreads }; if (on) myThreads[id] = true; else delete myThreads[id]; return { myThreads } }),
  loadMyThreads: async () => { try { const ids = await api.get<string[]>('/users/@me/threads'); set({ myThreads: Object.fromEntries(ids.map((i) => [i, true as const])) }) } catch { /* ignore */ } },
  setViewAs: (viewAs) => set({ viewAs }),
  setCallIgnored: (channelId, on) => set((s) => { const callIgnored = { ...s.callIgnored }; if (on) callIgnored[channelId] = true; else delete callIgnored[channelId]; return { callIgnored } }),
  setVoiceInvite: (voiceInvite) => set({ voiceInvite }),
  mentionCounts: {},
  notifSettings: {},
  messages: {},
  hasMore: {},
  hasNewer: {},
  loadingMessages: {},
  messageLoadError: {},
  online: {},
  platforms: {},
  activities: {},
  idle: {},
  users: {},
  typing: {},
  typingStyles: {},
  readStates: {},
  receipts: {},
  lastMessageId: {},
  activeChannelId: null,
  editTarget: null,
  readyCount: 0,
  mobilePane: initialPane(),
  membersOpen: typeof window !== 'undefined' && window.innerWidth >= 1024,
  ageTick: 0,
  bumpAge: () => set((s) => ({ ageTick: s.ageTick + 1 })),
  dmProfileOpen: (() => { try { return localStorage.getItem(STORAGE_PREFIX + 'dmProfile') !== '0' } catch { return true } })(),
  voiceStates: {},
  observing: {},
  setObserving: (guildId, expiresAt) => set((s) => { const observing = { ...s.observing }; if (expiresAt) observing[guildId] = expiresAt; else delete observing[guildId]; return { observing } }),
  mergeVoiceStates: (list) => set((s) => { const voiceStates = { ...s.voiceStates }; list.forEach((v) => (voiceStates[v.user_id] = v)); return { voiceStates } }),
  iceServers: [],
  myVoiceChannelId: null,
  voiceConnecting: false,
  callStatus: CALL_IDLE,
  micLost: false,
  deviceOffer: null,
  selfMute: false,
  selfDeaf: false,
  speaking: {},
  peerStatus: {},
  localCamera: null,
  localScreen: null,
  remoteMedia: {},
  watching: {},
  callE2ee: null,
  voiceSettings: loadSettings(),
  inputLevel: -100,
  transmitting: false,
  pttHeld: false,
  modal: null,
  tappedMessage: null,
  toast: [],

  setAuth: (token, user) => {
    // Profile refreshes pass this tab's own token back; writing it again would move every other tab onto this account.
    if (token !== get().token) setToken(token)
    rememberAccount(user, token)
    set({ token, user })
  },
  logout: () => {
    // Best effort: end the session server-side so the token is dead even if a copy survives. Already-revoked
    // sessions (SESSION_REVOKED, 401) just fail quietly.
    if (getToken()) api.post('/auth/logout').catch(() => {})
    forgetToken(getToken())
    setToken(null)
    set({
      token: null, user: null, ready: false, connected: false, guilds: {}, guildOrder: [], guildLayout: [], channels: {}, dms: {}, relationships: {},
      members: {}, membersLoaded: {}, bans: {}, bansLoaded: {}, roles: {}, emojis: {}, stickers: {}, bookmarks: {}, mentionCounts: {}, notifSettings: {}, messages: {}, hasMore: {}, online: {}, idle: {}, users: {}, typing: {}, typingStyles: {}, readStates: {}, lastMessageId: {}, modal: null,
      voiceStates: {}, observing: {}, myVoiceChannelId: null, voiceConnecting: false, callStatus: CALL_IDLE, micLost: false, deviceOffer: null, speaking: {}, peerStatus: {}, localCamera: null, localScreen: null, remoteMedia: {}, watching: {},
    })
  },

  applyReady: (r) => {
    const guilds: Record<string, Guild> = {}
    r.guilds.forEach((g) => (guilds[g.id] = g))
    const channels: Record<string, Channel> = {}
    r.channels.forEach((c) => (channels[c.id] = c))
    const dms: Record<string, DmChannel> = {}
    const users: Record<string, User> = { ...get().users }
    r.dm_channels.forEach((d) => {
      dms[d.id] = d
      d.recipients.forEach((u) => (users[u.id] = u))
    })
    const relationships: Record<string, Relationship> = {}
    ;(r.relationships ?? []).forEach((rel) => { relationships[rel.user.id] = rel; users[rel.user.id] = rel.user })
    const online: Record<string, true> = {}
    r.online.forEach((id) => (online[id] = true))
    const platforms: Record<string, string[]> = r.platforms ?? {}
    const idle: Record<string, true> = {}
    ;(r.idle ?? []).forEach((id) => (idle[id] = true))
    const readStates: Record<string, string | null> = {}
    r.read_states.forEach((rs) => (readStates[rs.channel_id] = rs.last_read_msg))
    const lastMessageId: Record<string, string> = {}
    r.last_message_ids.forEach((l) => (lastMessageId[l.channel_id] = l.message_id))
    const hiddenChannels = Object.fromEntries((r.hidden_channels ?? []).map((h) => [h.guild_id, h.channel_ids]))
    const communities: Record<string, CommunitySlim[]> = {}
    ;(r.communities ?? []).forEach((c) => (communities[c.guild_id] ??= []).push(c))
    const communityFollows = Object.fromEntries((r.community_follows ?? []).map((f) => [f.guild_id, f.community_ids]))
    const voiceStates: Record<string, VoiceState> = {}
    r.voice_states.forEach((v) => (voiceStates[v.user_id] = v))
    const roles: Record<string, Record<string, Role>> = {}
    ;(r.roles ?? []).forEach((role) => { (roles[role.guild_id] ??= {})[role.id] = role })
    const emojis: Record<string, Emoji[]> = {}
    r.guilds.forEach((g) => (emojis[g.id] = []))
    ;(r.emojis ?? []).forEach((e) => (emojis[e.guild_id] ??= []).push(e))
    const stickers: Record<string, Sticker[]> = {}
    r.guilds.forEach((g) => (stickers[g.id] = []))
    ;(r.stickers ?? []).forEach((st) => (stickers[st.guild_id] ??= []).push(st))
    // Seed our own member row per guild so permission checks work before the full member list loads.
    const members: Record<string, Record<string, Member>> = {}
    ;(r.me_members ?? []).forEach((m) => { members[m.guild_id] = { [m.user_id]: m } })
    const bookmarks: Record<string, true> = {}
    ;(r.bookmarks ?? []).forEach((id) => (bookmarks[id] = true))
    const guildLayout = reconcile(r.guild_layout ?? [], r.guilds.map((g) => g.id))
    const mentionCounts: Record<string, number> = {}
    ;(r.mention_counts ?? []).forEach((m) => (mentionCounts[m.channel_id] = m.count))
    const notifSettings: Record<string, NotifSetting> = {}
    ;(r.notification_settings ?? []).forEach((n) => (notifSettings[n.target_id] = n))
    set({
      voiceStates, iceServers: r.ice_servers ?? [],
      // READY is a snapshot taken when the socket connected; a verification that landed in between must not be undone.
      user: (() => { const cur = get().user; return cur?.id === r.user.id && cur.email_verified_at && !r.user.email_verified_at ? { ...r.user, email_verified_at: cur.email_verified_at } : r.user })(), guilds, guildOrder: r.guilds.map((g) => g.id), channels, dms, relationships, online, platforms, idle, activities: r.activities ?? {}, users, readStates, lastMessageId, hiddenChannels, communities, communityFollows, roles, emojis, stickers, bookmarks, guildLayout, mentionCounts, notifSettings,
      ready: true, connected: true,
      // Drop cached messages/members on (re)connect: we may have missed events. The channel on screen keeps its
      // rows so nothing goes blank; ChatPane refreshes it when readyCount changes.
      messages: (() => { const a = get().activeChannelId; const cur = a ? get().messages[a] : undefined; return a && cur ? { [a]: cur } : {} })(),
      hasMore: {}, members, membersLoaded: {}, bans: {}, bansLoaded: {},
      readyCount: get().readyCount + 1,
    })
    // This tab's token (the one the socket connected with), not localStorage's: another tab may have switched it.
    rememberAccount(r.user, get().token)
  },
  setConnected: (connected) => set({ connected }),

  upsertGuild: (g) => set((s) => {
    const { channels: gchannels, roles: groles, emojis: gemojis, stickers: gstickers, communities: gcommunities, community_follows: gfollows, ...guild } = g
    const channels = { ...s.channels }
    gchannels?.forEach((c) => (channels[c.id] = c))
    const guildOrder = s.guildOrder.includes(guild.id) ? s.guildOrder : [...s.guildOrder, guild.id]
    const roles = groles ? { ...s.roles, [guild.id]: Object.fromEntries(groles.map((r) => [r.id, r])) } : s.roles
    const emojis = gemojis || !s.emojis[guild.id] ? { ...s.emojis, [guild.id]: gemojis ?? [] } : s.emojis
    const stickers = gstickers || !s.stickers[guild.id] ? { ...s.stickers, [guild.id]: gstickers ?? [] } : s.stickers
    const guildLayout = reconcile(s.guildLayout, guildOrder)
    // A server I just joined or was added to carries its communities and my follows; plain updates carry neither.
    const communities = gcommunities ? { ...s.communities, [guild.id]: gcommunities } : s.communities
    const communityFollows = gcommunities ? { ...s.communityFollows, [guild.id]: gfollows ?? [] } : s.communityFollows
    return { guilds: { ...s.guilds, [guild.id]: { ...s.guilds[guild.id], ...guild } }, channels, guildOrder, roles, emojis, stickers, communities, communityFollows, guildLayout }
  }),
  setGuildEmojis: (guildId, emojis) => set((s) => ({ emojis: { ...s.emojis, [guildId]: emojis } })),
  sounds: {},
  studio: {},
  loadStudio: async (channelId) => { try { const list = await api.get<StudioSession[]>(`/channels/${channelId}/studio/sessions`); set((s) => ({ studio: { ...s.studio, [channelId]: list } })) } catch { /* ignore */ } },
  studioTrackSize: (channelId, trackId, size) => set((s) => {
    const list = s.studio[channelId]
    if (!list?.some((x) => x.tracks.some((tr) => tr.id === trackId))) return {}
    return { studio: { ...s.studio, [channelId]: list.map((x) => ({ ...x, tracks: x.tracks.map((tr) => (tr.id === trackId ? { ...tr, size: Math.max(tr.size, size) } : tr)) })) } }
  }),
  events: {},
  liveEvents: {},
  loadLiveEvents: async () => {
    try {
      const list = await api.get<GuildEvent[]>('/users/@me/events/active')
      const by: Record<string, GuildEvent[]> = {}
      for (const e of list) (by[e.guild_id] ??= []).push(e)
      set({ liveEvents: by })
    } catch { /* ignore */ }
  },
  loadEvents: async (guildId) => { try { const list = await api.get<GuildEvent[]>(`/guilds/${guildId}/events`); set((s) => ({ events: { ...s.events, [guildId]: list } })) } catch { /* ignore */ } },
  setSounds: (guildId, sounds) => set((s) => ({ sounds: { ...s.sounds, [guildId]: sounds } })),
  loadSounds: async (guildId) => { try { const list = await api.get<Sound[]>(`/guilds/${guildId}/sounds`); get().setSounds(guildId, list) } catch { /* ignore */ } },
  setGuildStickers: (guildId, stickers) => set((s) => ({ stickers: { ...s.stickers, [guildId]: stickers } })),
  setInstance: (instance) => set({ instance }),
  setNotifSetting: (n) => set((s) => { const notifSettings = { ...s.notifSettings }; if (n.deleted) delete notifSettings[n.target_id]; else notifSettings[n.target_id] = n; return { notifSettings } }),
  updateNotif: async (target, body) => {
    try { const n = await api.put<NotifSetting>(`/users/@me/notification-settings/${target}`, body); get().setNotifSetting(n) } catch (e) { get().pushToast((e as Error).message, 'error') }
  },
  setGuildLayout: (items, save) => {
    const layout = reconcile(items, get().guildOrder)
    set({ guildLayout: layout })
    if (save) api.put('/users/@me/guild-layout', layout).catch((e: Error) => get().pushToast(t('Could not save server layout: {error}', { error: e.message }), 'error'))
  },
  setBookmark: (messageId, on) => set((s) => { const bookmarks = { ...s.bookmarks }; if (on) bookmarks[messageId] = true; else delete bookmarks[messageId]; return { bookmarks } }),
  upsertRelationship: (r) => set((s) => ({ relationships: { ...s.relationships, [r.user.id]: r }, users: { ...s.users, [r.user.id]: r.user } })),
  removeRelationship: (userId) => set((s) => { const relationships = { ...s.relationships }; delete relationships[userId]; return { relationships } }),
  upsertRole: (r) => set((s) => ({ roles: { ...s.roles, [r.guild_id]: { ...(s.roles[r.guild_id] ?? {}), [r.id]: r } } })),
  removeRole: (guildId, roleId) => set((s) => {
    const g = { ...(s.roles[guildId] ?? {}) }; delete g[roleId]
    // Members lose the role too.
    const gm = s.members[guildId]
    const members = gm ? { ...s.members, [guildId]: Object.fromEntries(Object.entries(gm).map(([id, m]) => [id, m.roles.includes(roleId) ? { ...m, roles: m.roles.filter((x) => x !== roleId) } : m])) } : s.members
    return { roles: { ...s.roles, [guildId]: g }, members }
  }),
  setRoles: (guildId, list) => set((s) => ({ roles: { ...s.roles, [guildId]: Object.fromEntries(list.map((r) => [r.id, r])) } })),
  removeGuild: (id) => set((s) => {
    const guilds = { ...s.guilds }; delete guilds[id]
    const roles = { ...s.roles }; delete roles[id]
    const emojis = { ...s.emojis }; delete emojis[id]
    const stickers = { ...s.stickers }; delete stickers[id]
    const channels = { ...s.channels }
    Object.values(channels).forEach((c) => { if (c.guild_id === id) delete channels[c.id] })
    const members = { ...s.members }; delete members[id]
    const membersLoaded = { ...s.membersLoaded }; delete membersLoaded[id]
    const voiceStates = { ...s.voiceStates }
    Object.values(voiceStates).forEach((v) => { if (v.guild_id === id) delete voiceStates[v.user_id] })
    const communities = { ...s.communities }; delete communities[id]
    const communityFollows = { ...s.communityFollows }; delete communityFollows[id]
    const guildOrder = s.guildOrder.filter((g) => g !== id)
    return { guilds, channels, members, membersLoaded, voiceStates, roles, emojis, stickers, communities, communityFollows, guildOrder, guildLayout: reconcile(s.guildLayout, guildOrder) }
  }),
  upsertChannel: (c) => set((s) => {
    if (c.guild_id === null && 'recipients' in c) {
      const users = { ...s.users }
      c.recipients.forEach((u) => (users[u.id] = u))
      return { dms: { ...s.dms, [c.id]: c }, users }
    }
    return { channels: { ...s.channels, [c.id]: c } }
  }),
  removeChannel: (id) => set((s) => {
    const channels = { ...s.channels }; delete channels[id]
    const dms = { ...s.dms }; delete dms[id]
    const messages = { ...s.messages }; delete messages[id]
    return { channels, dms, messages }
  }),
  setMembers: (guildId, ms) => set((s) => {
    const map: Record<string, Member> = {}
    const users = { ...s.users }
    ms.forEach((m) => {
      map[m.user_id] = m
      const prev = users[m.user_id] as User | undefined
      users[m.user_id] = { id: m.user_id, username: m.username, display_name: m.display_name, avatar_url: m.avatar_url, status: m.status, bio: prev?.bio ?? '', created_at: prev?.created_at ?? m.joined_at, banner_url: prev?.banner_url ?? null, theme_primary: prev?.theme_primary ?? null, theme_accent: prev?.theme_accent ?? null, pronouns: prev?.pronouns ?? '', name_primary: m.name_primary ?? prev?.name_primary ?? null, name_accent: m.name_accent ?? prev?.name_accent ?? null, name_style: m.name_style ?? prev?.name_style ?? null, avatar_decoration: m.avatar_decoration ?? prev?.avatar_decoration, clan_tag: m.clan_tag ?? prev?.clan_tag, bot: prev?.bot, custom_status: m.custom_status ?? prev?.custom_status ?? '' }
    })
    return { members: { ...s.members, [guildId]: map }, membersLoaded: { ...s.membersLoaded, [guildId]: true }, users }
  }),
  upsertMember: (m) => set((s) => ({
    members: { ...s.members, [m.guild_id]: { ...(s.members[m.guild_id] ?? {}), [m.user_id]: m } },
  })),
  removeMember: (guildId, userId) => set((s) => {
    const g = { ...(s.members[guildId] ?? {}) }; delete g[userId]
    return { members: { ...s.members, [guildId]: g } }
  }),
  setBans: (guildId, bs) => set((s) => ({
    bans: { ...s.bans, [guildId]: Object.fromEntries(bs.map((b) => [b.user_id, b])) }, bansLoaded: { ...s.bansLoaded, [guildId]: true },
  })),
  upsertBan: (b) => set((s) => ({ bans: { ...s.bans, [b.guild_id]: { ...(s.bans[b.guild_id] ?? {}), [b.user_id]: b } } })),
  removeBan: (guildId, userId) => set((s) => {
    const g = { ...(s.bans[guildId] ?? {}) }; delete g[userId]
    return { bans: { ...s.bans, [guildId]: g } }
  }),
  addMessage: (m) => set((s) => {
    const list = s.messages[m.channel_id]
    // A replayed or re-delivered event must not count twice.
    if (list?.some((x) => x.id === m.id)) return {}
    const users = { ...s.users, [m.author.id]: { ...s.users[m.author.id], ...m.author, bio: s.users[m.author.id]?.bio ?? '', status: s.users[m.author.id]?.status ?? '' } }
    const lastMessageId = { ...s.lastMessageId, [m.channel_id]: m.id }
    // Your own messages (sent, forwarded, from any device) never count as unread for you. A webhook's posts carry
    // its creator as author but weren't sent by you (and the server doesn't mark them read for you): they count.
    const own = m.author.id === s.user?.id && !m.webhook_id
    const readStates = own ? { ...s.readStates, [m.channel_id]: m.id } : s.readStates
    // Every message in an accepted DM counts like a mention (Discord), which badges the DM in the server bar.
    const counts = !own && (mentionsMe(s, m) || (!!s.dms[m.channel_id] && !isRequest(s.dms[m.channel_id])))
    const mentionCounts = counts ? { ...s.mentionCounts, [m.channel_id]: (s.mentionCounts[m.channel_id] ?? 0) + 1 } : s.mentionCounts
    const typing = { ...s.typing }
    if (typing[m.channel_id]?.[m.author.id]) {
      typing[m.channel_id] = { ...typing[m.channel_id] }; delete typing[m.channel_id][m.author.id]
    }
    const dms = s.dms[m.channel_id] ? { ...s.dms, [m.channel_id]: { ...s.dms[m.channel_id], last_message_at: m.created_at } } : s.dms
    if (!list || s.hasNewer[m.channel_id]) return { users, lastMessageId, readStates, mentionCounts, typing, dms }
    // Live append at the bottom: keep the window bounded by dropping the oldest (they page back in on scroll-up).
    let next = [...list, m]
    const extra: Partial<State> = {}
    const realCount = next.filter((x) => !x.local).length
    if (realCount > MAX_LOADED) { const firstReal = next.findIndex((x) => !x.local); next = [...next.slice(0, firstReal), ...next.slice(firstReal + 1)]; extra.hasMore = { ...s.hasMore, [m.channel_id]: true } }
    return { messages: { ...s.messages, [m.channel_id]: next }, users, lastMessageId, readStates, mentionCounts, typing, dms, ...extra }
  }),
  updateMessage: (m) => set((s) => {
    const list = s.messages[m.channel_id]
    if (!list) return {}
    return { messages: { ...s.messages, [m.channel_id]: list.map((x) => (x.id === m.id ? { ...m, reactions: x.reactions } : x)) } }
  }),
  removeMessage: (channelId, id) => set((s) => {
    const list = s.messages[channelId]
    // The newest message went: the channel's newest is now the one before it (or unknown when that isn't loaded), or
    // the pointer would sit on a message that no longer exists and nothing could ever be marked read past it.
    let lastMessageId = s.lastMessageId
    if (s.lastMessageId[channelId] === id) {
      lastMessageId = { ...s.lastMessageId }
      const prev = list && !s.hasNewer[channelId] ? list.filter((x) => x.id !== id && !x.local).at(-1) : undefined
      // Not loaded: keep it (older messages may still be unread) until the newest page comes in and says what's newest.
      if (prev) lastMessageId[channelId] = prev.id; else goneLast.add(id)
    }
    if (!list) return { lastMessageId }
    return { messages: { ...s.messages, [channelId]: list.filter((x) => x.id !== id) }, lastMessageId }
  }),
  prependMessages: (channelId, ms, hasMore) => set((s) => {
    const existing = s.messages[channelId] ?? []
    const ids = new Set(existing.map((m) => m.id))
    const fresh = ms.filter((m) => !ids.has(m.id))
    let merged = [...fresh, ...existing].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    // Bounded window: past MAX_LOADED rows, drop the newest (the reader is looking at old history) and let the
    // existing forward paging bring them back; the DOM never holds more than a few hundred messages.
    let hasNewer = s.hasNewer[channelId] ?? false
    const real = merged.filter((m) => !m.local)
    if (real.length > MAX_LOADED) { const local = merged.filter((m) => m.local); merged = [...real.slice(0, MAX_LOADED), ...local]; hasNewer = true }
    // First page of a channel: bring back any undelivered rows saved for it (they sort last: ids start with "local-").
    if (s.user && !merged.some((m) => m.local)) {
      const saved = readLocal(s.user.id)[channelId]
      if (saved?.length) merged.push(...saved)
    }
    return { messages: { ...s.messages, [channelId]: merged }, hasMore: { ...s.hasMore, [channelId]: hasMore }, hasNewer: { ...s.hasNewer, [channelId]: hasNewer } }
  }),
  // Starting a load clears the last failure; a failure is set by the loaders below.
  setLoadingMessages: (channelId, v) => set((s) => ({ loadingMessages: { ...s.loadingMessages, [channelId]: v }, ...(v && s.messageLoadError[channelId] ? { messageLoadError: { ...s.messageLoadError, [channelId]: false } } : {}) })),
  openThread: null,
  setOpenThread: (id) => set({ openThread: id }),
  threads: {},
  upsertThread: (t) => set((s) => ({ threads: { ...s.threads, [t.id]: t }, channels: s.channels[t.id] ? { ...s.channels, [t.id]: { ...s.channels[t.id], name: t.name } } : s.channels })),
  applyPollUpdate: (channelId, messageId, poll) => set((s) => {
    const list = s.messages[channelId]
    if (!list) return {}
    return { messages: { ...s.messages, [channelId]: list.map((m) => {
      if (m.id !== messageId) return m
      const mine = new Set((m.poll?.options ?? []).filter((o) => o.me).map((o) => o.id))
      return { ...m, poll: { ...poll, options: poll.options.map((o) => ({ ...o, me: mine.has(o.id) })) } }
    }) } }
  }),
  sendPoll: async (channelId, poll) => {
    const m = await api.post<Message>(`/channels/${channelId}/messages`, { content: '', poll })
    get().addMessage(m)
    get().setReadState(channelId, m.id)
  },
  applyReaction: (channelId, messageId, emoji, userId, add, burst = false) => set((s) => {
    const list = s.messages[channelId]
    if (!list) return {}
    const me = s.user?.id === userId
    return {
      messages: {
        ...s.messages,
        [channelId]: list.map((m) => {
          if (m.id !== messageId) return m
          const same = (r: { emoji: string; burst?: boolean }) => r.emoji === emoji && !!r.burst === burst
          const existing = m.reactions.find(same)
          let reactions = m.reactions
          if (add) {
            reactions = existing
              ? m.reactions.map((r) => (same(r) ? { ...r, count: r.count + 1, me: r.me || me } : r))
              : [...m.reactions, { emoji, count: 1, me, ...(burst ? { burst } : {}) }]
          } else if (existing) {
            reactions = m.reactions
              .map((r) => (same(r) ? { ...r, count: r.count - 1, me: me ? false : r.me } : r))
              .filter((r) => r.count > 0)
          }
          return { ...m, reactions }
        }),
      },
    }
  }),
  setPresence: (userId, isOnline, plats, away) => set((s) => {
    const online = { ...s.online }; const platforms = { ...s.platforms }; const idle = { ...s.idle }
    if (isOnline) { online[userId] = true; platforms[userId] = plats ?? s.platforms[userId] ?? [] } else { delete online[userId]; delete platforms[userId] }
    if (isOnline && away) idle[userId] = true; else delete idle[userId]
    if (!isOnline && s.activities[userId]) { const activities = { ...s.activities }; delete activities[userId]; return { online, platforms, idle, activities } }
    return { online, platforms, idle }
  }),
  setActivity: (userId, a) => set((s) => {
    const activities = { ...s.activities }
    if (a) activities[userId] = a; else delete activities[userId]
    return { activities }
  }),
  upsertUser: (u) => set((s) => {
    const members = { ...s.members }
    for (const gid of Object.keys(members)) {
      const m = members[gid][u.id]
      // Cosmetics follow the user too: a member row prefers its own copy, so a stale one would win over the update.
      if (m) members[gid] = { ...members[gid], [u.id]: { ...m, display_name: u.display_name, avatar_url: u.avatar_url, status: u.status, name_primary: u.name_primary, name_accent: u.name_accent, name_style: u.name_style, avatar_decoration: u.avatar_decoration ?? m.avatar_decoration, clan_tag: u.clan_tag ?? m.clan_tag, nameplate: u.nameplate ?? m.nameplate } }
    }
    const dms = { ...s.dms }
    for (const id of Object.keys(dms)) {
      if (dms[id].recipients.some((r) => r.id === u.id)) {
        dms[id] = { ...dms[id], recipients: dms[id].recipients.map((r) => (r.id === u.id ? u : r)) }
      }
    }
    const messages = { ...s.messages }
    for (const cid of Object.keys(messages)) {
      if (messages[cid].some((m) => m.author.id === u.id)) {
        messages[cid] = messages[cid].map((m) => (m.author.id === u.id ? { ...m, author: { ...m.author, ...u } } : m))
      }
    }
    const user = s.user && s.user.id === u.id ? { ...s.user, ...u } : s.user
    const relationships = s.relationships[u.id] ? { ...s.relationships, [u.id]: { ...s.relationships[u.id], user: u } } : s.relationships
    return { users: { ...s.users, [u.id]: u }, members, dms, messages, user, relationships }
  }),
  setTyping: (channelId, userId, indicator) => set((s) => ({
    typing: { ...s.typing, [channelId]: { ...(s.typing[channelId] ?? {}), [userId]: Date.now() } },
    typingStyles: JSON.stringify(s.typingStyles[userId]) === JSON.stringify(indicator) ? s.typingStyles : { ...s.typingStyles, [userId]: indicator },
  })),
  pruneTyping: () => set((s) => {
    const now = Date.now()
    let changed = false
    const typing: Record<string, Record<string, number>> = {}
    for (const cid of Object.keys(s.typing)) {
      const entries = Object.entries(s.typing[cid]).filter(([, t]) => now - t < 8000)
      if (entries.length !== Object.keys(s.typing[cid]).length) changed = true
      if (entries.length) typing[cid] = Object.fromEntries(entries)
    }
    return changed ? { typing } : {}
  }),
  setReadState: (channelId, msgId) => set((s) => { const mentionCounts = { ...s.mentionCounts }; if (msgId && msgId === s.lastMessageId[channelId]) delete mentionCounts[channelId]; return { readStates: { ...s.readStates, [channelId]: msgId }, mentionCounts } }),
  setActiveChannel: (id) => set({ activeChannelId: id }),
  setEditTarget: (id) => set({ editTarget: id }),
  setMobilePane: (mobilePane) => set({ mobilePane }),
  setMembersOpen: (membersOpen) => set({ membersOpen }),
  setDmProfileOpen: (open) => { try { localStorage.setItem(STORAGE_PREFIX + 'dmProfile', open ? '1' : '0') } catch { /* ignore */ } set({ dmProfileOpen: open }) },
  applyVoiceState: (v) => set((s) => {
    const voiceStates = { ...s.voiceStates }
    if (v.channel_id) voiceStates[v.user_id] = v; else delete voiceStates[v.user_id]
    const speaking = { ...s.speaking }
    if (!v.channel_id) delete speaking[v.user_id]
    return { voiceStates, speaking }
  }),
  setMyVoice: (channelId, connecting = false) => set((s) => ({ myVoiceChannelId: channelId, voiceConnecting: connecting, ...(channelId !== s.myVoiceChannelId ? { watching: {} } : {}), ...(channelId ? {} : { speaking: {}, peerStatus: {}, remoteMedia: {}, localCamera: null, localScreen: null }) })),
  setSelfVoiceFlags: (selfMute, selfDeaf) => set({ selfMute, selfDeaf }),
  setCallStatus: (callStatus) => set({ callStatus }),
  setMicLost: (micLost) => set({ micLost }),
  setDeviceOffer: (deviceOffer) => set({ deviceOffer }),
  setSpeaking: (userId, on) => set((s) => {
    if (!!s.speaking[userId] === on) return {}
    const speaking = { ...s.speaking }
    if (on) speaking[userId] = true; else delete speaking[userId]
    return { speaking }
  }),
  setPeerStatus: (userId, status) => set((s) => {
    const peerStatus = { ...s.peerStatus }
    if (status) peerStatus[userId] = status; else delete peerStatus[userId]
    const remoteMedia = { ...s.remoteMedia }
    if (!status) delete remoteMedia[userId]
    return { peerStatus, remoteMedia }
  }),
  updateVoiceSettings: (patch) => set((s) => {
    const voiceSettings = { ...s.voiceSettings, ...patch }
    saveSettings(voiceSettings)
    return { voiceSettings }
  }),
  setInputLevel: (inputLevel, transmitting) => set((s) => (s.inputLevel === inputLevel && s.transmitting === transmitting ? {} : { inputLevel, transmitting })),
  setPttHeld: (pttHeld) => set((s) => (s.pttHeld === pttHeld ? {} : { pttHeld })),
  noiseEngine: 'standard',
  setNoiseEngine: (noiseEngine) => set((s) => (s.noiseEngine === noiseEngine ? {} : { noiseEngine })),
  setLocalMedia: (m) => set((s) => ({ localCamera: m.camera === undefined ? s.localCamera : m.camera, localScreen: m.screen === undefined ? s.localScreen : m.screen })),
  setCallE2ee: (callE2ee) => set({ callE2ee }),
  setWatching: (userId, on) => set((s) => { const watching = { ...s.watching }; if (on) watching[userId] = true; else delete watching[userId]; return { watching } }),
  setRemoteMedia: (userId, kind, stream) => set((s) => ({
    remoteMedia: { ...s.remoteMedia, [userId]: { ...(s.remoteMedia[userId] ?? { camera: null, screen: null }), [kind]: stream } },
  })),
  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),
  setTappedMessage: (tappedMessage) => set({ tappedMessage }),
  pushToast: (text, kind = 'info', action) => {
    const id = toastSeq++
    set((s) => ({ toast: [...s.toast, { id, text, kind, action }] }))
    setTimeout(() => get().dismissToast(id), action ? 8000 : 4000)
  },
  dismissToast: (id) => set((s) => ({ toast: s.toast.filter((t) => t.id !== id) })),

  setReceipts: (channelId, list) => set((s) => ({ receipts: { ...s.receipts, [channelId]: Object.fromEntries(list.map((r) => [r.user_id, r.message_id])) } })),
  applyReceipt: (channelId, userId, messageId) => set((s) => { const cur = s.receipts[channelId]?.[userId]; if (cur && cur >= messageId) return {}; return { receipts: { ...s.receipts, [channelId]: { ...(s.receipts[channelId] ?? {}), [userId]: messageId } } } }),
  failDelivery: (channelId, draft) => set((s) => {
    const me = s.user; if (!me) return {}
    const n = ++localSeq
    const content = draft.content || (draft.sticker_id ? 'Sticker' : draft.attachment_ids.length ? `${draft.attachment_ids.length} attachment${draft.attachment_ids.length === 1 ? '' : 's'}` : '')
    const now = new Date().toISOString()
    const failed: Message = { id: `local-failed-${n}`, channel_id: channelId, author: me, content, reply_to: draft.reply_to, created_at: now, edited_at: null, pinned_at: null, reactions: [], attachments: [], kind: 'default', local: 'failed', draft }
    const notice: Message = { id: `local-notice-${n}`, channel_id: channelId, author: RIBBIT, content: '', reply_to: null, created_at: now, edited_at: null, pinned_at: null, reactions: [], attachments: [], kind: 'ribbit', local: 'notice', ref_id: failed.id }
    const list = [...(s.messages[channelId] ?? []), failed, notice]
    writeLocal(me.id, channelId, list.filter((m) => m.local))
    return { messages: { ...s.messages, [channelId]: list } }
  }),
  retryLocal: async (channelId, id) => {
    const m = (get().messages[channelId] ?? []).find((x) => x.id === id)
    if (!m?.draft) return
    try {
      const sent = await api.post<Message>(`/channels/${channelId}/messages`, { content: m.draft.content, reply_to: m.draft.reply_to, attachment_ids: m.draft.attachment_ids, sticker_id: m.draft.sticker_id })
      get().discardLocal(channelId, id)
      get().addMessage(sent)
      get().setReadState(channelId, sent.id)
    } catch (e) {
      if ((e as { code?: string }).code !== 'undeliverable') get().pushToast((e as Error).message, 'error')
    }
  },
  discardLocal: (channelId, id) => set((s) => {
    const list = s.messages[channelId]
    if (!list) return {}
    const next = list.filter((x) => x.id !== id && x.ref_id !== id)
    if (s.user) writeLocal(s.user.id, channelId, next.filter((m) => m.local))
    return { messages: { ...s.messages, [channelId]: next } }
  }),
  applyListened: (channelId, messageId, attachmentId, userId, plays) => set((s) => {
    const list = s.messages[channelId]
    if (!list?.some((m) => m.id === messageId)) return {}
    const apply = (a: Attachment): Attachment => {
      if (a.id !== attachmentId) return a
      const listened_by = a.listened_by?.includes(userId) ? a.listened_by : [...(a.listened_by ?? []), userId]
      return plays == null ? (listened_by === a.listened_by ? a : { ...a, listened_by }) : { ...a, listened_by, plays: Math.max(plays, a.plays ?? 0) }
    }
    return { messages: { ...s.messages, [channelId]: list.map((m) => (m.id !== messageId ? m : { ...m, attachments: (m.attachments ?? []).map(apply) })) } }
  }),
  loadUntil: async (channelId, messageId) => {
    for (let i = 0; i < 60; i++) {
      const list = get().messages[channelId] ?? []
      if (list.some((m) => m.id === messageId)) return true
      if (!list.length || get().hasMore[channelId] === false || list[0].id < messageId) return false
      await get().loadMessages(channelId, list[0].id)
      if ((get().messages[channelId] ?? []).length === list.length) return false
    }
    return false
  },
  loadAround: async (channelId, anchor) => {
    const s = get()
    if (s.loadingMessages[channelId]) return
    s.setLoadingMessages(channelId, true)
    try {
      const ms = await api.get<Message[]>(`/channels/${channelId}/messages?around=${anchor}&limit=50`)
      const older = ms.filter((m) => m.id <= anchor).length, newer = ms.length - older
      const local = (get().messages[channelId] ?? []).filter((m) => m.local)
      set((st) => ({ messages: { ...st.messages, [channelId]: [...ms, ...local] }, hasMore: { ...st.hasMore, [channelId]: older >= 25 }, hasNewer: { ...st.hasNewer, [channelId]: newer >= 25 } }))
    } catch {
      set((st) => ({ messageLoadError: { ...st.messageLoadError, [channelId]: true } }))
    } finally {
      get().setLoadingMessages(channelId, false)
    }
  },
  loadNewer: async (channelId) => {
    const s = get()
    if (s.loadingMessages[channelId] || !s.hasNewer[channelId]) return
    const list = (s.messages[channelId] ?? []).filter((m) => !m.local)
    if (!list.length) return
    s.setLoadingMessages(channelId, true)
    try {
      const ms = await api.get<Message[]>(`/channels/${channelId}/messages?after=${list[list.length - 1].id}&limit=50`)
      set((st) => {
        const cur = st.messages[channelId] ?? []
        const ids = new Set(cur.map((m) => m.id))
        const fresh = ms.filter((m) => !ids.has(m.id))
        let real = [...cur.filter((m) => !m.local), ...fresh]; const local = cur.filter((m) => m.local)
        let hasMore = st.hasMore[channelId]
        if (real.length > MAX_LOADED) { real = real.slice(real.length - MAX_LOADED); hasMore = true }
        return { messages: { ...st.messages, [channelId]: [...real, ...local] }, hasNewer: { ...st.hasNewer, [channelId]: ms.length === 50 }, hasMore: { ...st.hasMore, [channelId]: hasMore } }
      })
    } catch {
      set((st) => ({ messageLoadError: { ...st.messageLoadError, [channelId]: true } }))
    } finally {
      get().setLoadingMessages(channelId, false)
    }
  },
  loadLatest: async (channelId) => {
    const s = get()
    if (s.loadingMessages[channelId]) return
    s.setLoadingMessages(channelId, true)
    try {
      const ms = await api.get<Message[]>(`/channels/${channelId}/messages?limit=50`)
      const local = (get().messages[channelId] ?? []).filter((m) => m.local)
      set((st) => ({ messages: { ...st.messages, [channelId]: [...ms, ...local] }, hasMore: { ...st.hasMore, [channelId]: ms.length === 50 }, hasNewer: { ...st.hasNewer, [channelId]: false } }))
      fixGoneLast(channelId, ms)
    } catch {
      set((st) => ({ messageLoadError: { ...st.messageLoadError, [channelId]: true } }))
    } finally {
      get().setLoadingMessages(channelId, false)
    }
  },
  loadMessages: async (channelId, before) => {
    const s = get()
    if (s.loadingMessages[channelId]) return
    if (before && s.hasMore[channelId] === false) return
    s.setLoadingMessages(channelId, true)
    try {
      const q = before ? `?before=${before}&limit=50` : '?limit=50'
      const ms = await api.get<Message[]>(`/channels/${channelId}/messages${q}`)
      get().prependMessages(channelId, ms, ms.length === 50)
      if (!before) fixGoneLast(channelId, ms)
    } catch {
      set((st) => ({ messageLoadError: { ...st.messageLoadError, [channelId]: true } }))
    } finally {
      get().setLoadingMessages(channelId, false)
    }
  },
  loadMembers: async (guildId) => {
    try {
      const ms = await api.get<Member[]>(`/guilds/${guildId}/members`)
      get().setMembers(guildId, ms)
    } catch { /* ignore */ }
  },
  loadBans: async (guildId) => {
    try {
      const bs = await api.get<Ban[]>(`/guilds/${guildId}/bans`)
      get().setBans(guildId, bs)
    } catch { /* ignore */ }
  },
  sendMessage: async (channelId, content, replyTo, attachmentIds = [], stickerId = null, descriptions, opts) => {
    const m = await api.post<Message>(`/channels/${channelId}/messages`, { content, reply_to: replyTo ?? null, attachment_ids: attachmentIds, sticker_id: stickerId, ...(descriptions && Object.keys(descriptions).length ? { attachment_descriptions: descriptions } : {}), ...(opts?.tts ? { tts: true } : {}), ...(opts?.statusReply ? { status_reply: opts.statusReply } : {}) })
    get().addMessage(m)
    get().setReadState(channelId, m.id)
  },
  markRead: async (channelId) => {
    const s = get()
    // Observing never leaves a trace in the server: no read state, so no read receipts.
    const gid = s.channels[channelId]?.guild_id
    if ((gid && s.observing[gid]) || s.observing[channelId]) return
    const last = s.lastMessageId[channelId], read = s.readStates[channelId]
    // Only ever forward: a device that missed newer messages must not move the pointer (and others' "seen") back.
    if (!last || (read && read >= last)) return
    s.setReadState(channelId, last)
    try { await api.put(`/channels/${channelId}/read`, { message_id: last }) } catch { /* ignore */ }
  },
}))

/** Newest messages deleted while their channel wasn't loaded: the channel's newest is unknown until its newest page loads. */
const goneLast = new Set<string>()
/** The newest page of a channel arrived: if its "newest message" was deleted meanwhile, the page's newest is the real one. */
function fixGoneLast(channelId: string, page: Message[]) {
  const s = useStore.getState(), last = s.lastMessageId[channelId]
  if (!last || !goneLast.has(last)) return
  goneLast.delete(last)
  const newest = page.filter((m) => !m.local).reduce<string | undefined>((a, m) => (!a || m.id > a ? m.id : a), undefined)
  const lastMessageId = { ...s.lastMessageId }
  if (newest) lastMessageId[channelId] = newest; else delete lastMessageId[channelId]
  useStore.setState({ lastMessageId })
}

// ---- Selectors / helpers ----
export function isUnread(s: Pick<State, 'readStates' | 'lastMessageId'>, channelId: string): boolean {
  const last = s.lastMessageId[channelId]
  if (!last) return false
  const read = s.readStates[channelId]
  return !read || read < last
}

/** Unread AND allowed to show as such: anything but muted. The notification level ("Only @mentions", "Nothing")
 *  decides what notifies you, not what is marked unread (as in Discord, and as the guide says). */
export function showsUnread(s: Pick<State, 'readStates' | 'lastMessageId' | 'channels' | 'dms' | 'notifSettings'> & Partial<Pick<State, 'guilds'>>, channelId: string): boolean {
  if (!isUnread(s, channelId)) return false
  return !effective(s.notifSettings, s.channels[channelId] ?? s.dms[channelId], s.guilds, s.channels).muted
}

/** Muted (here, anywhere above it, or the server) or set to Nothing: nothing from it may alert you (sound,
 *  notification, ring, the app icon's number). Mirrors the server's `push::silenced`. */
export function silencedFor(s: Pick<State, 'channels' | 'dms' | 'notifSettings'> & Partial<Pick<State, 'guilds'>>, channelId: string): boolean {
  const e = effective(s.notifSettings, s.channels[channelId] ?? s.dms[channelId], s.guilds, s.channels)
  return e.muted || e.level === 'nothing'
}

/** Blocked or ignored: nothing from them alerts you. */
export function shunned(s: Pick<State, 'relationships' | 'user'>, userId: string): boolean {
  return s.relationships[userId]?.kind === 'blocked' || !!s.user?.ignored_users?.includes(userId)
}

/** Mention badges show unless the place is set to "nothing" (muted places still badge mentions, like Discord). */
export function showsMentions(s: Pick<State, 'channels' | 'dms' | 'notifSettings'>, channelId: string): boolean {
  return effective(s.notifSettings, s.channels[channelId] ?? s.dms[channelId], undefined, s.channels).level !== 'nothing'
}

export function guildUnread(s: Pick<State, 'readStates' | 'lastMessageId' | 'channels' | 'dms' | 'notifSettings'> & Partial<Pick<State, 'guilds' | 'hiddenChannels' | 'communities' | 'communityFollows'>>, guildId: string): boolean {
  if (mutedTarget(s.notifSettings, guildId)) return false
  // Threads only badge the server when they mention you (see guildMentions), not for every reply; channels hidden
  // from my list (Channels & Roles) don't either, since there is nowhere to see them.
  const hidden = s.hiddenChannels?.[guildId]
  // Channels of communities I don't follow stay quiet too (mentions still count, see guildMentions).
  const quiet = unfollowedCategoryIds(s.communities?.[guildId] ?? NO_COMMUNITIES, s.communityFollows?.[guildId] ?? NO_FOLLOWS)
  return Object.values(s.channels).some((c) => c.guild_id === guildId && c.kind !== 'thread' && !hidden?.includes(c.id) && !(c.parent_id && quiet.has(c.parent_id)) && showsUnread(s, c.id))
}

export function dmUnreadCount(s: Pick<State, 'readStates' | 'lastMessageId' | 'dms' | 'channels' | 'notifSettings'>): number {
  return Object.keys(s.dms).filter((id) => showsUnread(s, id)).length
}

/** Accepted, unmuted DMs with unread messages (and their count), newest first: shown under Home in the server bar. */
export function unreadDms(s: Pick<State, 'mentionCounts' | 'readStates' | 'lastMessageId' | 'dms' | 'channels' | 'notifSettings'> & Partial<Pick<State, 'observing'>>): { dm: DmChannel; count: number }[] {
  return Object.values(s.dms)
    .filter((d) => !isRequest(d) && !s.observing?.[d.id] && showsUnread(s, d.id) && (s.mentionCounts[d.id] ?? 0) > 0)
    .sort((a, b) => (s.lastMessageId[b.id] ?? '').localeCompare(s.lastMessageId[a.id] ?? ''))
    .map((dm) => ({ dm, count: s.mentionCounts[dm.id] }))
}

/** Incoming friend requests awaiting my answer. */
/** DMs waiting in Message Requests (from non-friends, not yet accepted or ignored). */
export function messageRequests(s: Pick<State, 'dms'>): DmChannel[] {
  return Object.values(s.dms).filter((d) => d.request_state === 'pending')
}
export function spamRequests(s: Pick<State, 'dms'>): DmChannel[] {
  return Object.values(s.dms).filter((d) => d.request_state === 'spam')
}
export const isRequest = (d: DmChannel | undefined) => !!d && !!d.request_state && d.request_state !== 'accepted'

export function pendingCount(s: Pick<State, 'relationships'>): number {
  return Object.values(s.relationships).filter((r) => r.kind === 'incoming').length
}

export interface VoiceInvite { channel_id: string; guild_id: string; channel_name: string; from: User }

export function isBlocked(s: Pick<State, 'relationships'>, userId: string): boolean {
  return s.relationships[userId]?.kind === 'blocked'
}

export function voiceParticipants(s: Pick<State, 'voiceStates'>, channelId: string): VoiceState[] {
  return Object.values(s.voiceStates).filter((v) => v.channel_id === channelId)
}

type PermState = Pick<State, 'guilds' | 'roles' | 'members' | 'user' | 'channels'> & Partial<Pick<State, 'viewAs' | 'observing'>>

/** What an observing admin may do in every channel (mirrors perms::OBSERVE_PERMS): look, never act. */
export const OBSERVE_PERMS = bor(P.VIEW_CHANNEL, P.READ_MESSAGE_HISTORY)
const observingOnly = (s: PermState, guildId: string) => !!s.observing?.[guildId] && !!s.user && !s.members[guildId]?.[s.user.id]

/** Permission context for me in a server, honouring View Server as Role (not owner, only those roles, no timeout). */
function myCtx(s: PermState, guildId: string) {
  const guild = s.guilds[guildId]
  if (!guild || !s.user) return null
  const member = s.members[guildId]?.[s.user.id]
  const va = s.viewAs?.guildId === guildId ? s.viewAs : null
  if (va) return { guild: { ...guild, owner_id: '' }, roles: s.roles[guildId] ?? {}, member: member ? { ...member, roles: va.roleIds, timeout_until: null } : ({ user_id: s.user.id, roles: va.roleIds } as unknown as Member), mfa: undefined }
  return { guild, roles: s.roles[guildId] ?? {}, member, mfa: !!(s.user.mfa_enabled || s.user.has_passkey), guest: !!s.user.guest }
}

/** My guild-wide permissions (0 when not a member or not loaded). */
export function myGuildPerms(s: PermState, guildId: string): number {
  if (observingOnly(s, guildId)) return OBSERVE_PERMS
  const ctx = myCtx(s, guildId)
  if (!ctx || !s.user) return 0
  return guildPerms(ctx, s.user.id)
}

/** My permissions inside a channel. DMs grant everything, except one I'm only observing. */
export function myChannelPerms(s: PermState, channelId: string): number {
  if (s.observing?.[channelId]) return OBSERVE_PERMS
  const c = s.channels[channelId]
  if (!c) return s.user ? ALL_PERMS : 0
  if (!c.guild_id) return ALL_PERMS
  if (observingOnly(s, c.guild_id)) return OBSERVE_PERMS
  const ctx = myCtx(s, c.guild_id)
  if (!ctx || !s.user) return 0
  return channelPerms(ctx, s.user.id, c)
}
// Every bit, 31 (Schedule Messages) included.
const ALL_PERMS = -1 >>> 0

/** Does this message mention the current user, one of their roles, or everyone? */
export function mentionsMe(s: Pick<State, 'user' | 'members' | 'notifSettings' | 'channels' | 'dms'>, m: Message): boolean {
  const me = s.user?.id
  if (!me) return false
  const eff = effective(s.notifSettings, s.channels[m.channel_id] ?? s.dms[m.channel_id], undefined, s.channels)
  if (m.mention_everyone && !eff.suppressEveryone) return true
  if (m.mentions?.includes(me)) return true
  if (m.referenced?.author.id === me && getNotifPrefs().replyMentions) return true
  if (m.mention_roles?.length && !eff.suppressRoles) { for (const g of Object.values(s.members)) { const mine = g[me]?.roles ?? []; if (m.mention_roles.some((r) => mine.includes(r))) return true } }
  return false
}

/** Unread mentions summed over a server's channels. */
export function guildMentions(s: Pick<State, 'mentionCounts' | 'channels' | 'dms' | 'notifSettings'>, guildId: string): number {
  return Object.entries(s.mentionCounts).reduce((n, [cid, c]) => (s.channels[cid]?.guild_id === guildId && showsMentions(s, cid) ? n + c : n), 0)
}

/** Lets the scale check (`e2e/communityscale.mjs`) time one `guildUnread` over the live state, as the server bar does on every change. */
if (typeof window !== 'undefined') (window as unknown as { __parleyUnread?: unknown }).__parleyUnread = (guildId: string) => { const s = useStore.getState(); const t = performance.now(); guildUnread(s, guildId); return performance.now() - t }
