import ThemePreviewBar from '../components/ThemePreviewBar'
import { lookOf, setGuildLook, useColorThemes } from '../lib/colorThemes'
import { toggleOverlay } from '../lib/overlay'
import { FAMILY_CODE_KEY } from '../components/modals/settings/FamilyTab'
import { saveClip } from '../lib/clips'
import { toggleHand } from '../lib/hands'
import { unseenEntry } from '../lib/changelog'
import { useEffect, useRef, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store'
import { api, ApiError } from '../lib/api'
import { loadObserved, type Observation } from '../lib/observe'
import GuildBar from '../components/GuildBar'
import ChannelSidebar from '../components/ChannelSidebar'
import DmSidebar from '../components/DmSidebar'
import ChatView from '../components/ChatView'
import MemberList from '../components/MemberList'
import HomeView from '../components/HomeView'
import RequestsView from '../components/RequestsView'
import VoiceView from '../components/VoiceView'
import Modals from '../components/modals'
import ErrorBoundary from '../components/ErrorBoundary'
import IncomingCall from '../components/IncomingCall'
import { VoiceInviteBanner } from '../components/CallExtras'
import MiniCall from '../components/MiniCall'
import CallNotices from '../components/CallStatus'
import UserPanel from '../components/UserPanel'
import { NavColumn } from '../components/SplitLayout'
import VerifyBanner from '../components/VerifyBanner'
import GuestBanner from '../components/GuestBanner'
import { lastChannel, rememberChannel } from '../lib/dm'
import { usePhone } from '../lib/swipe'
import { usePaneDrag } from '../lib/paneDrag'
import { useKeybinds } from '../lib/keybinds'
import { dismissKeyboard, isDesktop, setNativeNavigator } from '../lib/native'
import { setAppNavigator } from '../lib/appNav'
import { voice } from '../lib/voice'
import { initBadge } from '../lib/badge'
import { installLinkGuard } from '../lib/links'
import { getPrefs, setPrefs } from '../lib/prefs'
import StreamerBanner from '../components/StreamerBanner'
import UpdateBanner from '../components/UpdateBanner'
import { useMemo } from 'react'
import { t, useT } from '../lib/i18n'
import TitleBar from '../components/TitleBar'
import { initShareIn } from '../lib/shareIn'
import type { Guild } from '../lib/types'
import CommunityPage from '../components/CommunityPage'
import { defaultChannel } from '../lib/channelOrder'
import { NO_COMMUNITIES, NO_FOLLOWS, unfollowedCategoryIds } from '../lib/communities'
import { mutedTarget } from '../lib/notify'

/**
 * Two route trees share the URL: one picks the sidebar, one picks the main content.
 * On phones only one pane is on screen at a time (`mobilePane`); on wider screens
 * guild bar + sidebar + content + member list sit side by side.
 */
export default function AppShell() {
  useT() // re-render when the language changes
  useEffect(() => { initBadge() }, [])
  // Shared from another app (the phone's share sheet): pick a chat for it.
  useEffect(() => initShareIn(), [])
  useEffect(() => installLinkGuard(), [])
  // A parent scanned their teen's Family Center QR code: open Family Center with the code filled in.
  useEffect(() => {
    const u = new URL(location.href); const code = u.searchParams.get('family')
    if (!code) return
    try { sessionStorage.setItem(FAMILY_CODE_KEY, code) } catch { /* ignore */ }
    u.searchParams.delete('family'); history.replaceState(history.state, '', u.pathname + u.search + u.hash)
    useStore.getState().openModal({ kind: 'userSettings', tab: 'family' })
  }, [])
  // What's New: once per new changelog entry, after the first connection.
  const ready = useStore((s) => !!s.user && s.connected)
  useEffect(() => { if (ready && unseenEntry()) useStore.getState().openModal({ kind: 'whatsNew' }) }, [ready])
  const connected = useStore((s) => s.connected)
  // Only say "Reconnecting…" when it takes a moment: coming back to the app or a blip usually reconnects within a second.
  const [showReconnecting, setShowReconnecting] = useState(false)
  useEffect(() => {
    if (connected) { setShowReconnecting(false); return }
    const id = setTimeout(() => setShowReconnecting(true), 2000)
    return () => clearTimeout(id)
  }, [connected])
  const pane = useStore((s) => s.mobilePane)
  // Phones: drag between the channel list and the chat (lib/paneDrag); a left swipe on the chat opens the member list
  // in a server, and a right swipe closes it again.
  const panes = useRef<HTMLDivElement>(null)
  const phone = usePhone()
  const { pathname } = useLocation()
  const inGuild = !/^\/channels\/@me(\/|$)/.test(pathname)
  // Leaving a chat (back to the list, or anywhere else) puts the keyboard away. The composer never takes the focus by
  // itself on a touch screen, so this can't fight a chat that was just opened.
  useEffect(() => { if (phone) dismissKeyboard() }, [phone, pane, pathname])
  const membersOpen = useStore((s) => s.membersOpen)
  const setMembersOpen = useStore((s) => s.setMembersOpen)
  const setMobilePane = useStore((s) => s.setMobilePane)
  usePaneDrag(panes, { enabled: phone, pane, onPane: setMobilePane, onLeft: inGuild && !membersOpen ? () => setMembersOpen(true) : undefined, onRightInstead: membersOpen ? () => setMembersOpen(false) : undefined })
  const announcement = useStore((s) => s.instance.announcement)
  // Ask for notification permission on the first click/keypress, not at load: Safari/WebKit only allows the
  // prompt from a user gesture (and logs an error otherwise), and Chrome ranks gesture-driven prompts better.
  // After the click has finished, never on pointerdown: Chrome's permission bubble opening between the press and the
  // release swallowed that first click (View Full Profile, the settings gear did nothing until clicked again).
  useEffect(() => {
    if (!('Notification' in window) || Notification.permission !== 'default') return
    const ask = () => { cleanup(); setTimeout(() => { try { void Notification.requestPermission() } catch { /* ignore */ } }, 0) }
    const cleanup = () => { window.removeEventListener('click', ask); window.removeEventListener('keyup', ask) }
    window.addEventListener('click', ask); window.addEventListener('keyup', ask)
    return cleanup
  }, [])
  return (
    <div className="h-full flex flex-col overflow-hidden relative safe-area safe-strips" data-phone-pane={pane}>
      <a href="#messages" onClick={(e) => { e.preventDefault(); (document.querySelector<HTMLElement>('[data-message-list]') ?? document.querySelector<HTMLElement>('main'))?.focus() }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[300] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-white" data-skip-link>{t('Skip to messages')}</a>
      <Shortcuts />
      <TitleBar />
      <ThemePreviewBar />
      <GuestBanner />
      <VerifyBanner />
      <StreamerBanner />
      <UpdateBanner />
      <div ref={panes} className="flex-1 min-h-0 flex overflow-hidden relative">
      {!connected && showReconnecting && (
        <div className="absolute top-0 inset-x-0 z-40 bg-warn text-black text-xs font-semibold text-center py-1">{t('Reconnecting…')}</div>
      )}
      {announcement && connected && (
        <div className="absolute top-0 inset-x-0 z-40 bg-accent text-white text-xs font-semibold text-center py-1 px-3 truncate" data-announcement>{announcement}</div>
      )}
      <NavColumn hidden={pane === 'content'}>
        <div className="flex flex-1 min-h-0">
          <GuildBar />
          <Routes>
            <Route path="@me/*" element={<DmSidebar />} />
            <Route path=":guildId/*" element={<GuildSidebar />} />
            <Route path="*" element={<div className="w-[var(--sidebar-w)] tab:w-[224px] phone:flex-1 bg-bg-1" />} />
          </Routes>
        </div>
        {/* Discord's self card floats across the bottom of both the server column and the channel list. */}
        <UserPanel />
      </NavColumn>
      <div className="contents" data-pane-content>
      <ErrorBoundary>
      <Routes>
        <Route path="@me" element={<HomeView />} />
        <Route path="@me/requests" element={<RequestsView />} />
        <Route path="@me/:channelId" element={<DmChat />} />
        <Route path=":guildId" element={<GuildRedirect />} />
        <Route path=":guildId/c/:slug" element={<CommunityMain />} />
        <Route path=":guildId/:channelId" element={<GuildMain />} />
        <Route path="*" element={<Navigate to="/channels/@me" replace />} />
      </Routes>
      </ErrorBoundary>
      </div>
      <Modals />
      <IncomingCall />
      <VoiceInviteBanner />
      <MiniCall />
      <CallNotices floating />
      </div>
    </div>
  )
}

function GuildSidebar() {
  const { guildId = '' } = useParams()
  return <ChannelSidebar guildId={guildId} />
}

function DmChat() {
  const { channelId = '' } = useParams()
  const dm = useStore((s) => s.dms[channelId])
  const setMobilePane = useStore((s) => s.setMobilePane)
  // Any way of landing on a DM (sidebar, profile "Message", search) should reveal it on phones. Only on landing: the
  // DM object changes with every message, and a phone that went back to the DM list keeps the DM's URL.
  const exists = !!dm
  useEffect(() => { if (exists) setMobilePane('content') }, [channelId, exists, setMobilePane])
  if (!dm) return <MissingDm channelId={channelId} />
  return <ChatView channel={dm} />
}

/** A DM link that isn't in my list: for an admin, a conversation being observed (lib/observe.ts) that hasn't loaded yet; else home. */
function MissingDm({ channelId }: { channelId: string }) {
  const [gone, setGone] = useState(false)
  useEffect(() => {
    setGone(false)
    if (!useStore.getState().user?.is_admin) { setGone(true); return }
    void api.get<Observation[]>('/admin/observations').catch(() => [] as Observation[]).then(async (live) => {
      const mine = live.filter((o) => o.channel_id === channelId)
      if (mine.length) await loadObserved(mine)
      if (!useStore.getState().dms[channelId]) setGone(true)
    })
  }, [channelId])
  if (gone) return <Navigate to="/channels/@me" replace />
  return <div className="flex-1" />
}

/** `/channels/:guildId` lands on the channel you last had open in that server, else its first text channel. */
/** /channels/:guildId — render the remembered (or first text) channel straight away and tidy the URL. */
function GuildRedirect() {
  const { guildId = '' } = useParams()
  const channels = useStore((s) => s.channels)
  const guild = useStore((s) => s.guilds[guildId])
  const communities = useStore((s) => s.communities[guildId] ?? NO_COMMUNITIES)
  const follows = useStore((s) => s.communityFollows[guildId] ?? NO_FOLLOWS)
  const navigate = useNavigate()
  const remembered = lastChannel(guildId)
  // Without a remembered channel: the first text channel in sidebar order, never inside a community the member does not follow.
  const target = (remembered && channels[remembered]?.guild_id === guildId ? channels[remembered] : undefined)
    ?? defaultChannel(Object.values(channels).filter((c) => c.guild_id === guildId), unfollowedCategoryIds(communities, follows))
  const targetId = target?.id
  // Rendering never waits for the navigation: the URL is fixed up for bookmarks/reloads, but the view is already there.
  useEffect(() => { if (guild && targetId) navigate(`/channels/${guildId}/${targetId}`, { replace: true }) }, [guild, guildId, targetId, navigate])
  if (!guild) return <MissingGuild guildId={guildId} />
  if (!targetId) return <div className="flex-1 phone:hidden" />
  return <GuildMain channelOverride={targetId} />
}

/** The server's colour theme while you're in it (Appearance decides whether it beats your own). */
function useGuildLook(guild: Pick<Guild, 'theme'> | undefined) {
  const themeList = useColorThemes()
  const guildTheme = JSON.stringify(guild?.theme ?? null)
  useEffect(() => { setGuildLook(lookOf(guild?.theme)); return () => setGuildLook(null) }, [guildTheme, themeList]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** `/channels/:guildId/c/:slug`: a community's page in place of a channel (no member list; the sidebar is the server's as usual). */
function CommunityMain() {
  const { guildId = '', slug = '' } = useParams()
  const guild = useStore((s) => s.guilds[guildId])
  const setMobilePane = useStore((s) => s.setMobilePane)
  useGuildLook(guild)
  // Landing on a page (link, prompt, browse) reveals it on phones.
  useEffect(() => { setMobilePane('content') }, [guildId, slug, setMobilePane])
  if (!guild) return <MissingGuild guildId={guildId} />
  return <CommunityPage guildId={guildId} slug={slug} />
}

function GuildMain({ channelOverride }: { channelOverride?: string } = {}) {
  const params = useParams()
  const guildId = params.guildId ?? ''
  const channelId = channelOverride ?? params.channelId ?? ''
  useEffect(() => { if (guildId && channelId) rememberChannel(guildId, channelId) }, [guildId, channelId])
  const guild = useStore((s) => s.guilds[guildId])
  const channel = useStore((s) => s.channels[channelId])
  const loadMembers = useStore((s) => s.loadMembers)
  const hasMembers = useStore((s) => !!s.membersLoaded[guildId])
  const navigate = useNavigate()

  useEffect(() => { if (guild && !hasMembers) loadMembers(guildId) }, [guild, guildId, hasMembers, loadMembers])
  // The server's colour theme while you're in it (Appearance decides whether it beats your own).
  useGuildLook(guild)
  useEffect(() => { if (guild && !channel && !channelOverride) navigate(`/channels/${guildId}`, { replace: true }) }, [guild, channel, guildId, navigate, channelOverride])

  if (!guild) return <MissingGuild guildId={guildId} />
  if (!channel || channel.guild_id !== guildId) return <div className="flex-1 phone:hidden" />
  return (
    <>
      {/* Text channels take the member list beside the chat under their header (Discord); voice views keep it beside them. */}
      {channel.kind === 'voice' || channel.kind === 'stage' || channel.kind === 'project'
        ? <><VoiceView channel={channel} /><MemberList guildId={guildId} /></>
        : <ChatView channel={channel} members={<MemberList guildId={guildId} />} />}
    </>
  )
}


/**
 * A server link that isn't one of yours: if the server was deleted or taken down (410 server_unavailable) say so,
 * otherwise go home.
 */
function MissingGuild({ guildId }: { guildId: string }) {
  const t = useT()
  const [gone, setGone] = useState<boolean | null>(null)
  useEffect(() => {
    if (!guildId || guildId === '@me') { setGone(false); return }
    api.get(`/guilds/${guildId}`).then(async () => {
      // Reachable but not in my list: a server I'm observing as an admin (lib/observe.ts) that hasn't loaded yet.
      if (useStore.getState().user?.is_admin) {
        const live = await api.get<{ guild_id: string; expires_at: string }[]>('/admin/observations').catch(() => [])
        const mine = live.filter((o) => o.guild_id === guildId)
        if (mine.length) { await loadObserved(mine); return }
      }
      setGone(false)
    }).catch((e) => setGone(e instanceof ApiError && e.code === 'server_unavailable'))
  }, [guildId])
  if (gone === null) return <div className="flex-1" />
  if (!gone) return <Navigate to="/channels/@me" replace />
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center" data-server-unavailable>
      <div className="text-xl font-bold">{t('This server is no longer available')}</div>
      <p className="text-sm text-text-2 max-w-sm">{t('It was deleted or removed. Its channels and messages can no longer be opened.')}</p>
      <NavLink to="/channels/@me" className="btn-primary">{t('Go home')}</NavLink>
    </div>
  )
}

/** The rebindable keyboard shortcuts. Renders nothing. */
function Shortcuts() {
  const nav = useNavigate()
  useEffect(() => { setNativeNavigator((p) => nav(p)); setAppNavigator((p) => nav(p)); return () => setAppNavigator(null) }, [nav])
  // AppShell is mounted at /channels/*, so read the ids from the path rather than useParams.
  const { pathname } = useLocation()
  const [, guildId, channelId] = /^\/channels\/([^/]+)(?:\/([^/]+))?/.exec(pathname) ?? []
  const navigate = useNavigate()
  const setMembersOpen = useStore((s) => s.setMembersOpen)
  const openModal = useStore((s) => s.openModal)
  const selfMute = useStore((s) => s.selfMute)
  const selfDeaf = useStore((s) => s.selfDeaf)
  // Alt+↑/↓ walk the sidebar as it is shown (categories, collapsed ones, pins aside, or the DM list), so the
  // order always matches what you see; the unread variants skip to the next row marked unread.
  const step = (dir: -1 | 1, unreadOnly = false) => {
    const rows = [...document.querySelectorAll<HTMLAnchorElement>('[data-channel-item] > a[href], aside a[data-dm-row][href], aside a[data-group-row][href]')]
    const here = rows.findIndex((a) => a.getAttribute('href') === location.pathname)
    for (let i = here + dir; i >= 0 && i < rows.length; i += dir) {
      if (!unreadOnly || rows[i].dataset.unread === 'true') { navigate(rows[i].getAttribute('href')!); return }
    }
  }
  // Ctrl+Alt+↑/↓: the next server in the server bar.
  const stepServer = (dir: -1 | 1) => {
    const ids = [...document.querySelectorAll<HTMLElement>('[data-guild-icon]')].map((el) => el.dataset.guildIcon!)
    const i = ids.indexOf(guildId ?? '')
    const next = ids[i < 0 ? (dir > 0 ? 0 : ids.length - 1) : i + dir]
    if (next) navigate(`/channels/${next}`)
  }
  const handlers = useMemo(() => ({
    // A moderator's mute or deafen can't be undone from here: say so, where the key used to do nothing.
    toggleMute: () => { const s = useStore.getState(); const v = s.user ? s.voiceStates[s.user.id] : undefined; if (s.myVoiceChannelId && v?.mute) { s.pushToast(t('A moderator muted you. Only a moderator can unmute you.')); return } voice.setMute(!s.selfMute) },
    toggleDeafen: () => { const s = useStore.getState(); const v = s.user ? s.voiceStates[s.user.id] : undefined; if (s.myVoiceChannelId && v?.deaf) { s.pushToast(t('A moderator deafened you. Only a moderator can undo it.')); return } voice.setDeaf(!s.selfDeaf) },
    toggleMembers: () => setMembersOpen(!useStore.getState().membersOpen),
    focusComposer: () => document.querySelector<HTMLTextAreaElement>('textarea.composer-input')?.focus(),
    prevChannel: () => step(-1),
    nextChannel: () => step(1),
    openSettings: () => openModal({ kind: 'userSettings', tab: 'account' }),
    jumpToDate: () => document.querySelector<HTMLButtonElement>('[data-jump-date-btn]')?.click(),
    saveClip: () => { void saveClip() },
    jumpToCall: () => { const s = useStore.getState(); const id = s.myVoiceChannelId; if (!id) return; const g = s.channels[id]?.guild_id; navigate(g ? `/channels/${g}/${id}` : `/channels/@me/${id}`) },
    toggleOverlay: () => toggleOverlay(),
    toggleHand: () => toggleHand(),
    toggleStreamer: () => { const on = !getPrefs().streamer; setPrefs({ streamer: on }); useStore.getState().pushToast(on ? t('Streamer Mode on') : t('Streamer Mode off')) },
    quickSwitcher: () => { const s = useStore.getState(); if (s.modal?.kind === 'quickSwitcher') s.closeModal(); else openModal({ kind: 'quickSwitcher' }) },
    prevUnread: () => step(-1, true),
    nextUnread: () => step(1, true),
    prevServer: () => stepServer(-1),
    nextServer: () => stepServer(1),
    toggleInbox: () => document.querySelector<HTMLButtonElement>('[data-inbox-toggle]')?.click(),
    togglePins: () => document.querySelector<HTMLButtonElement>('[data-pins-toggle]')?.click(),
    showShortcuts: () => { const s = useStore.getState(); if (s.modal?.kind === 'shortcuts') s.closeModal(); else openModal({ kind: 'shortcuts' }) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [guildId, channelId, selfMute, selfDeaf])
  useKeybinds(handlers)
  // Typing a letter with nothing focused starts a message, as in Discord.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return
      const el = document.activeElement as HTMLElement | null
      if (el && el !== document.body && (el.matches('input, textarea, select, [contenteditable="true"]') || el.closest('[role=dialog], [role=menu], [data-context-menu]'))) return
      if (useStore.getState().modal) return
      document.querySelector<HTMLTextAreaElement>('textarea.composer-input')?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // The desktop app has no browser chrome: Alt+Left/Right and the mouse's back/forward buttons move through history.
  useEffect(() => {
    if (!isDesktop()) return
    // Not while typing: Alt/Option+arrows move the caret by word there.
    const onKey = (e: KeyboardEvent) => { if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !document.activeElement?.matches('input, textarea, [contenteditable="true"]')) { e.preventDefault(); if (e.key === 'ArrowLeft') history.back(); else history.forward() } }
    const onMouse = (e: MouseEvent) => { if (e.button === 3 || e.button === 4) { e.preventDefault(); if (e.button === 3) history.back(); else history.forward() } }
    window.addEventListener('keydown', onKey); window.addEventListener('mouseup', onMouse)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mouseup', onMouse) }
  }, [])
  // Event reminders: ten minutes before an event you RSVPed to (once per event per browser).
  const events = useStore((s) => s.events)
  const pushToast = useStore((s) => s.pushToast)
  useEffect(() => {
    const tick = () => {
      const now = Date.now()
      for (const list of Object.values(events)) for (const e of list) {
        const ns = useStore.getState().notifSettings
        if (!e.me_rsvp || ns[e.guild_id]?.mute_events || mutedTarget(ns, e.guild_id)) continue
        const ms = new Date(e.starts_at).getTime() - now
        if (ms > 10 * 60 * 1000 || ms < -60 * 1000) continue
        const key = `parley.reminded.${e.id}`
        try { if (localStorage.getItem(key)) continue; localStorage.setItem(key, '1') } catch { /* ignore */ }
        const mins = Math.max(1, Math.round(ms / 60000))
        pushToast(ms <= 0 ? t('{name} is starting now', { name: e.name }) : t('{name} starts in {n} min', { name: e.name, n: mins }))
        try { if ('Notification' in window && Notification.permission === 'granted') new Notification(e.name, { body: ms <= 0 ? t('Event is starting now') : t('Event starts in {n} min', { n: mins }) }) } catch { /* ignore */ }
      }
    }
    tick(); const timer = setInterval(tick, 30 * 1000); return () => clearInterval(timer)
  }, [events, pushToast])
  return null
}
