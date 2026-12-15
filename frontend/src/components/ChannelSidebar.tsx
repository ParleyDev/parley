import { useShallow } from 'zustand/react/shallow'
import { CropLayer } from './CropImg'
import { bgUrl } from '../lib/crop'
import { anchorOf } from '../lib/anchor'
import { useLongPress } from '../lib/longPress'
import { CalendarDays, Flame, Handshake, LayoutGrid, ChevronDown, ChevronsDownUp, ChevronsUpDown, Copy, Disc3, FolderPlus, Hash, Image as ImageIcon, Megaphone, MessageSquareText, HeadphoneOff, Link2, LogOut, MailCheck, MicOff, Pencil, Plus, Radio, Settings, Trash2, UserPlus, Video, Volume2, ShieldCheck, Lock } from 'lucide-react'
import ContextMenu, { useContextMenu, type MenuEntry } from './ContextMenu'
import { useUserMenu } from './UserContextMenu'
import Avatar from './Avatar'
import { useRef, useState, type DragEvent, useEffect, useMemo } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { isUnread, myChannelPerms, myGuildPerms, showsMentions, showsUnread, useStore, voiceParticipants } from '../store'
import { notifEntries } from './NotifMenu'
import { mutedTarget } from '../lib/notify'
import { takeWelcome } from '../lib/welcome'
import { VoiceTimer } from './CallExtras'
import { StudioActiveMark, useStudioActive } from './StudioNow'
import { deleteMyMessages } from '../lib/deleteMine'
import { AudioLines, Eraser, Hand, Bell, BellOff, BookOpenCheck, ListChecks, Tags, DoorOpen, Flag, EyeOff, Pin, PinOff, Check } from 'lucide-react'
import { togglePinned } from '../lib/pins'

const NO_PINS: string[] = []
import { EMPTY_ROLES, has, P } from '../lib/perms'
import StyledName from './StyledName'
import { api } from '../lib/api'
import { changedPositions } from '../lib/channelOrder'
import { getPrefs } from '../lib/prefs'
import type { Channel } from '../lib/types'
import { STORAGE_PREFIX } from '../lib/brand'
import { useT, tn } from '../lib/i18n'
import { shownName } from '../lib/names'
import { NO_COMMUNITIES, NO_FOLLOWS, communityOfChannel, communityUnread, loadCollapsed, saveCollapsed, showCommunitiesSection, splitCategories } from '../lib/communities'
import { communityPath, parseCommunityPath } from '../lib/communityPage'
import { colorFor, initials } from '../lib/format'
import type { CommunitySlim } from '../lib/types'


/** Channel-list icon by kind; the server's rules channel gets a rulebook. */
export function chanIcon(c: Channel, rulesId?: string | null) {
  if (c.id === rulesId) return <BookOpenCheck size={18} data-rules-icon />
  return c.kind === 'voice' ? <Volume2 size={18} /> : c.kind === 'stage' ? <Radio size={18} /> : c.kind === 'studio' ? <Disc3 size={18} /> : c.kind === 'project' ? <AudioLines size={18} /> : c.kind === 'forum' ? (c.media ? <ImageIcon size={18} /> : <MessageSquareText size={18} />) : c.kind === 'directory' ? <LayoutGrid size={18} /> : c.news ? <Megaphone size={18} /> : <Hash size={18} />
}
export default function ChannelSidebar({ guildId }: { guildId: string }) {
  const t = useT()
  const guild = useStore((s) => s.guilds[guildId])
  const channels = useStore((s) => s.channels)
  const readStates = useStore((s) => s.readStates)
  const lastMessageId = useStore((s) => s.lastMessageId)
  const user = useStore((s) => s.user)
  const openModal = useStore((s) => s.openModal)
  const pushToast = useStore((s) => s.pushToast)
  const removeGuild = useStore((s) => s.removeGuild)
  const setMobilePane = useStore((s) => s.setMobilePane)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // The sidebar sits under a `:guildId/*` route, so the open channel comes from the path (a community page is not one).
  const channelId = /^\/channels\/[^/]+\/([^/]+)\/?$/.exec(pathname)?.[1]
  const [menu, setMenu] = useState(false)
  const markRead = useStore((s) => s.markRead)
  const allGuilds = useStore((s) => s.guilds)
  const [hideMuted, setHideMuted] = useState(() => { try { return localStorage.getItem(`${STORAGE_PREFIX}hideMuted.${guildId}`) === '1' } catch { return false } })
  useEffect(() => { try { setHideMuted(localStorage.getItem(`${STORAGE_PREFIX}hideMuted.${guildId}`) === '1') } catch { /* ignore */ } }, [guildId])
  const hiddenIds = useStore((s) => s.customize[guildId]?.hidden)
  const custLoaded = useStore((s) => !!s.customize[guildId])
  // Just joined: onboarding questions first (if any and not answered yet), else the welcome screen, once.
  const welcomeOn = !!guild?.welcome_screen?.enabled
  const onboardingOn = !!guild?.onboarding?.enabled && (guild?.onboarding?.questions?.length ?? 0) > 0
  useEffect(() => { void useStore.getState().loadCustomize(guildId) }, [guildId])
  useEffect(() => {
    if (!custLoaded) return
    const c = useStore.getState().customize[guildId]
    if (!(welcomeOn || onboardingOn) || !takeWelcome(guildId)) return
    if (onboardingOn && c && !c.onboarded) openModal({ kind: 'onboarding', guildId })
    else if (welcomeOn) openModal({ kind: 'welcome', guildId })
  }, [guildId, welcomeOn, onboardingOn, custLoaded, openModal]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggleHideMuted = () => setHideMuted((on) => { try { localStorage.setItem(`${STORAGE_PREFIX}hideMuted.${guildId}`, on ? '0' : '1') } catch { /* ignore */ } return !on })
  const voiceStates = useStore((s) => s.voiceStates)
  // Pinned channels (per account) also show in a Pinned section at the top, in the order they were pinned.
  const pinnedIds = useStore((s) => s.user?.pinned_channels) ?? NO_PINS
  const pinnedHere = pinnedIds.map((id) => channels[id]).filter((c): c is Channel => !!c && c.guild_id === guildId && c.kind !== 'category')
  const mentionCounts = useStore((s) => s.mentionCounts)
  const notifSettings = useStore((s) => s.notifSettings)
  const dms = useStore((s) => s.dms)
  const ctx = useContextMenu()
  const userMenu = useUserMenu(guildId)
  const perms = useStore((s) => myGuildPerms(s, guildId))
  const chanPerms = useStore(useShallow((s) => Object.fromEntries(Object.values(s.channels).filter((c) => c.guild_id === guildId).map((c) => [c.id, myChannelPerms(s, c.id)])) as Record<string, number>))
  // Hooks stay above the early return so the hook count never changes (e.g. when the server vanishes).
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}collapsed.${guildId}`) || '{}') } catch { return {} } })
  const toggleCollapsed = (id: string) => setCollapsed((c) => { const n = { ...c, [id]: !c[id] }; try { localStorage.setItem(`${STORAGE_PREFIX}collapsed.${guildId}`, JSON.stringify(n)) } catch { /* ignore */ } return n })
  // Drag and drop. One handler on the whole list works out a single insertion point from the pointer (see dropTarget),
  // so there are no overlapping per-row targets to flicker between and no gaps that mean something else.
  const [drag, setDrag] = useState<string | null>(null)
  const [target, setTarget] = useState<DropTarget | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // "Unread above / below" pills: whether unread rows are scrolled out of view, and whether any of them mention you.
  const [offscreen, setOffscreen] = useState<{ above: 0 | 1 | 2; below: 0 | 1 | 2 }>({ above: 0, below: 0 })
  const measureUnread = () => {
    const box = listRef.current; if (!box) return
    const view = box.getBoundingClientRect()
    let above: 0 | 1 | 2 = 0, below: 0 | 1 | 2 = 0
    for (const a of box.querySelectorAll<HTMLElement>('[data-channel-item] > a[data-unread]')) {
      const r = a.getBoundingClientRect(); const level = a.dataset.hasMention ? 2 : 1
      if (r.bottom < view.top + 8) above = Math.max(above, level) as 0 | 1 | 2
      else if (r.top > view.bottom - 8) below = Math.max(below, level) as 0 | 1 | 2
    }
    setOffscreen((o) => (o.above === above && o.below === below ? o : { above, below }))
  }
  useEffect(() => { const raf = requestAnimationFrame(measureUnread); return () => cancelAnimationFrame(raf) }) // after every render: unread rows may have changed
  useEffect(() => { const box = listRef.current; if (!box || typeof ResizeObserver === 'undefined') return; const ro = new ResizeObserver(() => measureUnread()); ro.observe(box); return () => ro.disconnect() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const jumpUnread = (dir: 'above' | 'below') => {
    const box = listRef.current; if (!box) return
    const view = box.getBoundingClientRect()
    const rows = [...box.querySelectorAll<HTMLElement>('[data-channel-item] > a[data-unread]')]
    const target = dir === 'above' ? rows.filter((a) => a.getBoundingClientRect().bottom < view.top + 8).pop() : rows.find((a) => a.getBoundingClientRect().top > view.bottom - 8)
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  const viewAs = useStore((s) => (s.viewAs?.guildId === guildId ? s.viewAs : null))
  const myThreads = useStore((s) => s.myThreads)
  const threadInfo = useStore((s) => s.threads)
  const allRoles = useStore((s) => s.roles[guildId] ?? EMPTY_ROLES)
  const guildCommunities = useStore((s) => s.communities[guildId]) ?? NO_COMMUNITIES
  const followedIds = useStore((s) => s.communityFollows[guildId]) ?? NO_FOLLOWS
  // Communities start expanded; this device remembers the collapsed ones (separately from ordinary categories).
  const [collapsedComm, setCollapsedComm] = useState(() => ({ guildId, ids: loadCollapsed(guildId) }))
  // Read from storage once per server (not on every render); a toggle then replaces it in state.
  const storedCollapsed = useMemo(() => loadCollapsed(guildId), [guildId])
  const commCollapsed = collapsedComm.guildId === guildId ? collapsedComm.ids : storedCollapsed
  const toggleCommunity = (id: string) => setCollapsedComm(() => {
    const ids = new Set(commCollapsed)
    if (!ids.delete(id)) ids.add(id)
    // Forget communities the member no longer follows, so the stored set does not grow without bound.
    const followedNow = new Set(followedIds)
    for (const x of ids) if (!followedNow.has(x)) ids.delete(x)
    saveCollapsed(guildId, ids); return { guildId, ids }
  })
  // Categories backing a community show only for members who follow it; a followed one is a block after the rest.
  // Memoised: with a thousand communities the split is too heavy to redo on every render.
  const split = useMemo(() => {
    const cats = Object.values(channels).filter((c) => c.guild_id === guildId && c.kind === 'category').sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    return splitCategories(cats, guildCommunities, followedIds)
  }, [channels, guildId, guildCommunities, followedIds])
  // The project playing or recording on this device: marked on its row, and listed under its studio while it does.
  const active = useStudioActive()
  if (!guild) return null
  const isOwner = user?.id === guild.owner_id
  const canInvite = has(perms, P.CREATE_INVITE)
  const canManageGuild = has(perms, P.MANAGE_GUILD) || has(perms, P.MANAGE_ROLES)
  const canCreate = has(perms, P.MANAGE_CHANNELS)
  const canEditChannel = (id: string) => has(chanPerms[id] ?? 0, P.MANAGE_CHANNELS) || has(chanPerms[id] ?? 0, P.MANAGE_ROLES)
  // View Server as Role hides what those roles can't see (categories stay while something in them is visible).
  const viewHidden = (c: Channel) => (!!viewAs && c.kind !== 'category' && !has(myChannelPerms(useStore.getState(), c.id), P.VIEW_CHANNEL)) || (c.id !== channelId && !!hiddenIds?.includes(c.id))
  const all = Object.values(channels).filter((c) => c.guild_id === guildId && !viewHidden(c)).sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
  const categories = all.filter((c) => c.kind === 'category')
  const list = all.filter((c) => c.kind !== 'category' && c.kind !== 'thread' && c.kind !== 'project')
  const catIds = new Set(categories.map((c) => c.id))
  const ownCategories = split.own.filter((c) => !viewHidden(c))
  const followedBlocks = split.followed.filter((f) => !viewHidden(f.category))
  const pagePath = parseCommunityPath(pathname)
  const shownCommunity = channelId && channels[channelId] ? communityOfChannel(channels[channelId], channels, guildCommunities) : null
  const highlightInto = (id: string) => target?.kind === 'channel' && target.into === id
  const uncategorized = list.filter((c) => !c.parent_id || !catIds.has(c.parent_id))
  const childrenOf = (id: string) => list.filter((c) => c.parent_id === id)
  // Unread and mentions, as the server icon counts them: a row says so for itself, a studio for its projects too
  // (their chats count, and a project only shows under its studio when it matters, or is unread).
  const unreadOf = (id: string) => showsUnread({ readStates, lastMessageId, channels, dms, notifSettings, guilds: allGuilds }, id)
  const mentionsOf = (id: string) => showsMentions({ channels, dms, notifSettings }, id) ? mentionCounts[id] ?? 0 : 0
  const projectsOf = (id: string) => all.filter((x) => x.kind === 'project' && x.parent_id === id)
  const projectExtra = (id: string) => <>{active?.channelId === id && <StudioActiveMark state={active.state} />}<VoiceTimer channelId={id} /></>
  const rowUnread = (c: Channel) => unreadOf(c.id) || (c.kind === 'studio' && projectsOf(c.id).some((x) => unreadOf(x.id) || mentionsOf(x.id) > 0))
  /** Apply the new places locally and save only the channels that moved; if saving fails, the old places come back. */
  const saveOrder = async (groups: { parent_id: string | null; ids: string[] }[], withParent = true) => {
    const stored = useStore.getState().channels
    const items = changedPositions(stored, groups, withParent)
    if (!items.length) return
    const before = Object.fromEntries(items.map((i) => [i.id, stored[i.id]]))
    useStore.setState((s) => ({ channels: { ...s.channels, ...Object.fromEntries(items.map((i) => [i.id, { ...s.channels[i.id], position: i.position, ...(withParent ? { parent_id: i.parent_id ?? null } : {}) }])) } }))
    try { await api.patch(`/guilds/${guildId}/channels/positions`, { items }) } catch (e) {
      useStore.setState((s) => ({ channels: { ...s.channels, ...before } }))
      pushToast((e as Error).message, 'error')
    }
  }
  /** A dragged category lands before `beforeCat` (null = last). Unchanged orders are not saved. */
  const dropCategory = (beforeCat: string | null) => {
    if (!drag || drag === beforeCat) return
    const current = ownCategories.map((c) => c.id)
    const ids = current.filter((id) => id !== drag)
    const i = beforeCat ? ids.indexOf(beforeCat) : -1
    ids.splice(i < 0 ? ids.length : i, 0, drag)
    if (ids.join() !== current.join()) void saveOrder([{ parent_id: null, ids }], false)
  }
  /** A dragged channel lands in group `parent` (null = uncategorized) before channel `before` (null = last). */
  const dropChannel = (parent: string | null, before: string | null) => {
    if (!drag || drag === before) return
    const dragged = list.find((c) => c.id === drag)
    if (!dragged) return
    const groupOf = (c: Channel) => (c.parent_id && catIds.has(c.parent_id) ? c.parent_id : null)
    const idsIn = (g: string | null) => list.filter((c) => groupOf(c) === g && c.id !== drag).map((c) => c.id)
    const from = groupOf(dragged)
    const target = idsIn(parent)
    const i = before ? target.indexOf(before) : -1
    target.splice(i < 0 ? target.length : i, 0, drag)
    if (from === parent && target.join() === list.filter((c) => groupOf(c) === parent).map((c) => c.id).join()) return
    // Only the group the channel left and the one it joined are renumbered: a server can hold a thousand categories.
    void saveOrder(from === parent ? [{ parent_id: parent, ids: target }] : [{ parent_id: from, ids: idsIn(from) }, { parent_id: parent, ids: target }])
  }
  const endDrag = () => { setDrag(null); setTarget(null) }
  const startDrag = (id: string) => (e: DragEvent<HTMLElement>) => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; setDrag(id) }
  const dragProps = (c: Channel) => canCreate ? { draggable: true, onDragStart: startDrag(c.id), onDragEnd: endDrag } : {}
  const catDragProps = (catId: string) => canCreate ? { draggable: true, onDragStart: startDrag(catId), onDragEnd: endDrag } : {}
  const listDropProps = canCreate ? {
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      if (!drag || !listRef.current) return
      e.preventDefault(); e.dataTransfer.dropEffect = 'move'
      const tg = dropTarget(listRef.current, e.clientY, drag, channels[drag]?.kind === 'category')
      if (tg?.key !== target?.key) setTarget(tg)
    },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => { if (!listRef.current?.contains(e.relatedTarget as Node | null)) setTarget(null) },
    onDrop: (e: DragEvent<HTMLDivElement>) => {
      if (!drag || !listRef.current) return
      e.preventDefault()
      const tg = dropTarget(listRef.current, e.clientY, drag, channels[drag]?.kind === 'category')
      if (tg?.kind === 'category') dropCategory(tg.before); else if (tg) dropChannel(tg.parent, tg.before)
      endDrag()
    },
  } : {}
  // Collapse or expand every category at once (remembered per server, like single toggles).
  const setAllCollapsed = (on: boolean) => { setAllCommunities(on); setCollapsed(() => {
    const n = Object.fromEntries(categories.map((c) => [c.id, on]))
    try { localStorage.setItem(`${STORAGE_PREFIX}collapsed.${guildId}`, JSON.stringify(n)) } catch { /* ignore */ }
    return n
  }) }
  const setAllCommunities = (on: boolean) => setCollapsedComm(() => { const ids = new Set(on ? followedBlocks.map((f) => f.community.id) : []); saveCollapsed(guildId, ids); return { guildId, ids } })
  const categoryMenu = (c: Channel, community?: CommunitySlim): MenuEntry[] => {
    const unreadKids = childrenOf(c.id).filter((k) => isUnread({ readStates, lastMessageId }, k.id))
    return [
    { label: t('Mark As Read'), icon: <MailCheck size={16} />, disabled: !unreadKids.length, onClick: () => { unreadKids.forEach((k) => markRead(k.id)) } },
    'sep',
    community ? { label: commCollapsed.has(community.id) ? t('Expand Category') : t('Collapse Category'), icon: <ChevronDown size={16} />, onClick: () => toggleCommunity(community.id) } : { label: collapsed[c.id] ? t('Expand Category') : t('Collapse Category'), icon: <ChevronDown size={16} />, onClick: () => toggleCollapsed(c.id) },
    { label: t('Collapse All Categories'), icon: <ChevronsDownUp size={16} />, onClick: () => setAllCollapsed(true) },
    { label: t('Expand All Categories'), icon: <ChevronsUpDown size={16} />, onClick: () => setAllCollapsed(false) },
    'sep',
    ...notifEntries(c.id, 'Category', notifSettings, { serverDefault: true }),
    ...(canCreate ? ['sep' as const, { label: t('Create Channel'), icon: <Plus size={16} />, onClick: () => openModal({ kind: 'createChannel', guildId, parentId: c.id }) }, { label: t('Edit Category'), icon: <Pencil size={16} />, onClick: () => openModal({ kind: 'editCategory', channelId: c.id }) }, { label: t('Delete Category'), icon: <Trash2 size={16} />, danger: true, onClick: () => openModal({ kind: 'confirm', title: t("Delete '{name}'", { name: c.name }), body: t('The channels inside {name} are kept and move to the top of the list.', { name: c.name }), danger: true, confirmLabel: t('Delete Category'), action: async () => { try { await api.delete(`/channels/${c.id}`) } catch (e) { pushToast((e as Error).message, 'error') } } }) }] : []),
    ...(getPrefs().developerMode ? ['sep' as const, { label: t('Copy Category ID'), icon: <Copy size={16} />, onClick: () => copyText(t('Category ID'), c.id) }] : []),
  ]
  }
  // Hide Muted Channels (per server, remembered in this browser): muted channels drop out unless you're in one.
  const isMutedRow = (c: Channel) => mutedTarget(notifSettings, c.id) || (!!c.parent_id && mutedTarget(notifSettings, c.parent_id))
  const row = (c: Channel) => hideMuted && c.id !== channelId && isMutedRow(c) ? null : (
    <div key={c.id} data-channel-item={c.id} data-channel-parent={c.parent_id && catIds.has(c.parent_id) ? c.parent_id : ''} className={drag === c.id ? 'opacity-40' : ''} {...dragProps(c)}>
      <ChannelRow to={`/channels/${guildId}/${c.id}`} icon={chanIcon(c, guild?.rules_channel_id)} name={c.name} locked={!!c.e2ee} mentions={mentionsOf(c.id)} muted={mutedTarget(notifSettings, c.id) || (!!c.parent_id && mutedTarget(notifSettings, c.parent_id))} onContextMenu={(e) => ctx.open(e, channelMenu(c))}
        unread={channelId !== c.id && rowUnread(c)} onClick={() => setMobilePane('content')}
        count={c.user_limit ? `${Object.values(voiceStates).filter((v) => v.channel_id === c.id).length}/${c.user_limit}` : undefined}
        extra={c.kind === 'project' ? projectExtra(c.id) : c.kind === 'voice' || c.kind === 'stage' ? <VoiceTimer channelId={c.id} /> : undefined}
        onSettings={canEditChannel(c.id) ? () => openModal({ kind: 'channelSettings', channelId: c.id }) : undefined} />
      {c.voice_status && <div className="ml-8 mr-2 -mt-0.5 mb-0.5 truncate text-xs text-text-2" title={c.voice_status} data-voice-status={c.id}>{c.voice_status}</div>}
      {/* Threads I'm in, and any that mention me (else a thread mention badges the server with nowhere to find it). */}
      {(c.kind === 'text' || c.kind === 'forum') && all.filter((x) => x.kind === 'thread' && x.parent_id === c.id && ((myThreads[x.id] && c.kind === 'text' && !threadInfo[x.id]?.archived_at) || mentionsOf(x.id) > 0)).map(({ id: tid }) => (
        <button key={tid} type="button" onClick={() => { navigate(`/channels/${guildId}/${c.id}`); useStore.getState().setOpenThread(tid); setMobilePane('content') }}
          className={`ml-6 mr-1 flex w-[calc(100%-1.75rem)] items-center gap-1.5 rounded-md px-2 py-0.5 text-left text-sm hover:bg-bg-3 hover:text-text-0 ${mentionsOf(tid) > 0 ? 'font-semibold text-text-0' : 'text-text-2'}`} data-sidebar-thread={tid}>
          <span className="text-text-2/70">↳</span><span className="min-w-0 flex-1 truncate">{channels[tid]?.name}</span>
          {mentionsOf(tid) > 0 && <span className="rounded-full bg-danger px-1.5 text-[11px] font-bold leading-4 text-white" data-sidebar-thread-mentions={mentionsOf(tid)}>{mentionsOf(tid)}</span>}
        </button>
      ))}
      {(c.kind === 'voice' || c.kind === 'stage') && <VoiceParticipants channelId={c.id} onUserMenu={(e, u) => ctx.open(e, userMenu(u, e.currentTarget.getBoundingClientRect()))} />}
      {/* A studio's projects that matter now: the open one, the one playing here, ones with a session on, and ones I'm in the band of. */}
      {c.kind === 'studio' && projectsOf(c.id).filter((x) => (x.id === channelId || x.id === active?.channelId || unreadOf(x.id) || mentionsOf(x.id) > 0 || Object.values(voiceStates).some((v) => v.channel_id === x.id) || (!!user && (x.engineer_ids?.includes(user.id) || x.artist_ids?.includes(user.id))))).map((x) => (
        <div key={x.id} className="ml-4" data-sidebar-project={x.id}>
          <ChannelRow to={`/channels/${guildId}/${x.id}`} icon={<AudioLines size={16} />} name={x.name} unread={channelId !== x.id && unreadOf(x.id)} mentions={mentionsOf(x.id)} onClick={() => setMobilePane('content')} extra={projectExtra(x.id)} />
          <VoiceParticipants channelId={x.id} onUserMenu={(e, u) => ctx.open(e, userMenu(u, e.currentTarget.getBoundingClientRect()))} />
        </div>
      ))}
    </div>
  )
  const copyText = async (label: string, text: string) => { try { await navigator.clipboard.writeText(text); pushToast(t('{label} copied', { label })) } catch { pushToast(t('Clipboard unavailable'), 'error') } }
  const channelMenu = (c: { id: string; name: string }): MenuEntry[] => {
    const unread = isUnread({ readStates, lastMessageId }, c.id)
    const canEdit = canEditChannel(c.id)
    return [
      { label: t('Mark As Read'), icon: <MailCheck size={16} />, disabled: !unread, onClick: () => markRead(c.id) },
      { label: pinnedIds.includes(c.id) ? t('Unpin Channel') : t('Pin Channel'), icon: pinnedIds.includes(c.id) ? <PinOff size={16} /> : <Pin size={16} />, onClick: () => togglePinned(c.id) },
      'sep',
      ...notifEntries(c.id, 'Channel', notifSettings, { serverDefault: true }),
      'sep',
      ...(canInvite ? [{ label: t('Invite People'), icon: <UserPlus size={16} />, accent: true, onClick: () => openModal({ kind: 'invite', guildId, channelId: c.id }) }] : []),
      { label: t('Copy Link'), icon: <Link2 size={16} />, onClick: () => copyText(t('Link'), `${location.origin}/channels/${guildId}/${c.id}`) },
      ...(canEdit ? ['sep' as const, { label: t('Edit Channel'), icon: <Settings size={16} />, onClick: () => openModal({ kind: 'channelSettings', channelId: c.id }) }] : []),
      ...(canEdit && list.length > 1 ? [{ label: t('Delete Channel'), icon: <Trash2 size={16} />, danger: true, onClick: () => openModal({ kind: 'confirm', title: t("Delete '{name}'", { name: c.name }), body: t('Are you sure you want to delete #{name}? This cannot be undone.', { name: c.name }), danger: true, confirmLabel: t('Delete Channel'), action: async () => { try { await api.delete(`/channels/${c.id}`) } catch (e) { pushToast((e as Error).message, 'error') } } }) }] : []),
      ...(getPrefs().developerMode ? ['sep' as const, { label: t('Copy Channel ID'), icon: <Copy size={16} />, onClick: () => copyText(t('Channel ID'), c.id) }] : []),
    ]
  }

  const leave = () => openModal({
    kind: 'confirm', title: t("Leave '{name}'", { name: guild.name }), body: t("Are you sure you want to leave {name}? You won't be able to rejoin unless you are re-invited.", { name: guild.name }), danger: true, confirmLabel: t('Leave Server'),
    action: async () => {
      try { await api.delete(`/guilds/${guildId}/members/@me`); removeGuild(guildId); navigate('/channels/@me') } catch (e) { pushToast((e as Error).message, 'error') }
    },
  })

  return (
    <aside aria-label={t('Channels')} className="w-[var(--sidebar-w)] tab:w-[224px] phone:w-auto phone:flex-1 min-w-0 shrink-0 bg-bg-1 flex flex-col">
      <div className="relative">
        {guild.banner_url ? (
          <div className="relative isolate h-[135px] bg-cover bg-center" style={{ backgroundImage: bgUrl(guild.banner_url) }} data-guild-banner>
            <CropLayer url={guild.banner_url} />
            <button onClick={() => setMenu((m) => !m)} className="absolute inset-x-0 top-0 h-12 px-4 flex items-center justify-between font-bold text-white text-left bg-gradient-to-b from-black/60 to-transparent hover:from-black/70 drop-shadow">
              <span className="truncate">{guild.name}{guild.partnered && <span title={t('Partnered server')} className="ml-1 inline-flex align-[-2px]" data-partnered><Handshake size={15} className="text-accent" /></span>}</span>
              <ChevronDown size={18} className={`transition ${menu ? 'rotate-180' : ''}`} />
            </button>
          </div>
        ) : (
          <button onClick={() => setMenu((m) => !m)} className="h-12 w-full px-4 flex items-center justify-between font-bold border-b border-line hover:bg-bg-3 transition text-left">
            <span className="truncate">{guild.name}{guild.partnered && <span title={t('Partnered server')} className="ml-1 inline-flex align-[-2px]" data-partnered><Handshake size={15} className="text-accent" /></span>}</span>
            <ChevronDown size={18} className={`text-text-1 transition ${menu ? 'rotate-180' : ''}`} />
          </button>
        )}
        {menu && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
            <div className="pop absolute left-2 right-2 top-full mt-1 z-40 rounded-xl bg-bg-0 border border-line shadow-2xl p-1.5 text-sm" onClick={() => setMenu(false)}>
              {canInvite && <MenuItem icon={<UserPlus size={16} />} onClick={() => openModal({ kind: 'invite', guildId })} accent>{t('Invite People')}</MenuItem>}
              <MenuItem icon={<BellOff size={16} />} onClick={(e) => { setMenu(false); ctx.open(e as React.MouseEvent, notifEntries(guildId, 'Server', notifSettings, { suppress: true, fallback: allGuilds[guildId]?.default_notifications })) }}>{mutedTarget(notifSettings, guildId) ? t('Unmute / Notifications') : t('Mute / Notifications')}</MenuItem>
              <MenuItem icon={<Bell size={16} />} onClick={() => openModal({ kind: 'guildNotifications', guildId })}>{t('Notification Settings')}</MenuItem>
              <MenuItem icon={<Pencil size={16} />} onClick={() => openModal({ kind: 'serverProfile', guildId })}>{t('Edit Server Profile')}</MenuItem>
              <MenuItem icon={<ListChecks size={16} />} onClick={() => openModal({ kind: 'browseChannels', guildId })}>{t('Browse Channels')}</MenuItem>
              {(Object.values(allRoles).some((r) => r.self_assignable || r.requirements) || onboardingOn) && <MenuItem icon={<Tags size={16} />} onClick={() => openModal({ kind: 'browseChannels', guildId, tab: 'roles' })}>{t('Channels & Roles')}</MenuItem>}
              <MenuItem icon={<EyeOff size={16} />} checked={hideMuted} onClick={() => { setMenu(false); toggleHideMuted() }}>{t('Hide Muted Channels')}</MenuItem>
              {guild.welcome_screen?.enabled && <MenuItem icon={<DoorOpen size={16} />} onClick={() => openModal({ kind: 'welcome', guildId })}>{t('Welcome Screen')}</MenuItem>}
              <MenuItem icon={<ShieldCheck size={16} />} onClick={() => openModal({ kind: 'guildPrivacy', guildId })}>{t('Privacy Settings')}</MenuItem>
              {canManageGuild && <MenuItem icon={<Settings size={16} />} onClick={() => openModal({ kind: 'guildSettings', guildId })}>{t('Server Settings')}</MenuItem>}
              {canCreate && <MenuItem icon={<Plus size={16} />} onClick={() => openModal({ kind: 'createChannel', guildId })}>{t('Create Channel')}</MenuItem>}
              <div className="h-px bg-line my-1" />
              {!isOwner && <MenuItem icon={<Flag size={16} />} onClick={() => openModal({ kind: 'report', userId: guild.owner_id, name: guild.name, guildId, server: true })} danger>{t('Report Server')}</MenuItem>}
              {/* Like Discord: deleting a server lives in Server Settings (Overview), behind typing its name; the quick menu
                  only offers leaving, to everyone but the owner. */}
              <MenuItem icon={<Eraser size={16} />} onClick={() => void deleteMyMessages({ guild_id: guildId }, guild.name)} danger><span data-delete-my-messages>{t('Delete My Messages')}</span></MenuItem>
              {!isOwner && <MenuItem icon={<LogOut size={16} />} onClick={leave} danger>{t('Leave Server')}</MenuItem>}
              {getPrefs().developerMode && <><div className="h-px bg-line my-1" /><MenuItem icon={<Copy size={16} />} onClick={() => void copyText(t('Server ID'), guildId)}>{t('Copy Server ID')}</MenuItem></>}
            </div>
          </>
        )}
      </div>

      {viewAs && (
        <div className="flex items-center gap-2 bg-accent/90 px-3 py-2 text-xs text-white" data-view-as={viewAs.roleIds.join(',')}>
          <span className="min-w-0 flex-1 truncate">{tn('Viewing as {roles}', { roles: <b>{viewAs.roleIds.map((r) => allRoles[r]?.name ?? t('role')).join(', ') || '@everyone'}</b> })}</span>
          <button type="button" onClick={() => useStore.getState().setViewAs(null)} className="shrink-0 rounded bg-white/20 px-2 py-0.5 font-semibold hover:bg-white/30" data-view-as-exit>{t('Back')}</button>
        </div>
      )}
      <div className="relative flex-1 min-h-0 flex flex-col">
      {offscreen.above > 0 && <button type="button" onClick={() => jumpUnread('above')} className={`absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded-full px-3 py-1 text-xs font-bold shadow-lg ${offscreen.above === 2 ? 'bg-danger text-white' : 'bg-bg-4 text-text-0'}`} data-unread-pill="above">{offscreen.above === 2 ? t('New mentions') : t('Unread')} ↑</button>}
      {offscreen.below > 0 && <button type="button" onClick={() => jumpUnread('below')} className={`absolute bottom-2 left-1/2 z-20 -translate-x-1/2 rounded-full px-3 py-1 text-xs font-bold shadow-lg ${offscreen.below === 2 ? 'bg-danger text-white' : 'bg-bg-4 text-text-0'}`} data-unread-pill="below">{offscreen.below === 2 ? t('New mentions') : t('Unread')} ↓</button>}
      <div ref={listRef} onScroll={measureUnread} className="relative flex-1 overflow-y-auto px-2 pt-3 space-y-4" data-channel-list {...listDropProps}>
        {target?.line !== undefined && <div className="pointer-events-none absolute left-2 right-2 z-10 h-0.5 rounded-full bg-accent" style={{ top: target.line - 1 }} data-drop-line />}
        <EventsRow guildId={guildId} />
        <ActivityRow guildId={guildId} />
        {pinnedHere.length > 0 && (
          <div className="space-y-0.5" data-pinned-channels>
            <div className="px-1 pb-0.5 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-text-2"><Pin size={11} /> {t('Pinned')}</div>
            {pinnedHere.map((c) => (
              <div key={c.id} data-pinned-channel={c.id}>
                <ChannelRow to={`/channels/${guildId}/${c.id}`} icon={chanIcon(c, guild?.rules_channel_id)} name={c.name}
                  unread={channelId !== c.id && rowUnread(c)} onClick={() => setMobilePane('content')} onContextMenu={(e) => ctx.open(e, channelMenu(c))}
                  mentions={mentionsOf(c.id)} />
              </div>
            ))}
          </div>
        )}
        <div className="space-y-0.5 min-h-2" data-channel-group="">
          {uncategorized.map(row)}
        </div>
        {ownCategories.map((cat) => (
          <Category key={cat.id} label={cat.name} open={!collapsed[cat.id]} onToggle={() => toggleCollapsed(cat.id)} highlight={target?.kind === 'channel' && target.into === cat.id} dragging={drag === cat.id} dragProps={catDragProps(cat.id)} testid={cat.id}
            onAdd={canCreate ? () => openModal({ kind: 'createChannel', guildId, parentId: cat.id }) : undefined} onContextMenu={(e) => ctx.open(e, categoryMenu(cat))}>
            {childrenOf(cat.id).filter((c) => !collapsed[cat.id] || c.id === channelId || rowUnread(c) || mentionsOf(c.id) > 0).map(row)}
          </Category>
        ))}
        {showCommunitiesSection(guildCommunities.length, followedBlocks.length, canCreate) && (
          <div className="space-y-0.5" data-communities-section>
            <div className="flex items-center gap-1 px-1 text-[11px] font-bold uppercase tracking-wider text-text-2">
              <span className="min-w-0 flex-1 truncate">{t('Communities')}</span>
              {guildCommunities.length > 0 && <button type="button" onClick={() => openModal({ kind: 'browseCommunities', guildId })} data-browse-communities className="shrink-0 rounded px-1 py-1 font-semibold normal-case tracking-normal hover:text-text-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{t('Browse')} · {guildCommunities.length}</button>}
              {canCreate && <button type="button" onClick={() => openModal({ kind: 'createChannel', guildId, initialKind: 'community' })} title={t('Create')} aria-label={t('Create')} data-community-create className="shrink-0 rounded p-0.5 hover:text-text-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><Plus size={16} /></button>}
            </div>
            {followedBlocks.map(({ community, category }) => {
              const open = !commCollapsed.has(community.id)
              const kids = childrenOf(category.id)
              const quiet = open ? { unread: false, mentions: 0 } : communityUnread(kids.map((k) => k.id), (id) => rowUnread(channels[id]), mentionsOf)
              const selected = shownCommunity?.id === community.id || (!!community.slug && pagePath?.slug === community.slug && pagePath.guildId === guildId)
              return (
                <div key={category.id} data-category={category.id} data-category-open={open ? '1' : '0'}>
                  <div data-category-header data-community={community.slug} data-community-open={open ? '1' : '0'} onContextMenu={(e) => ctx.open(e, categoryMenu(category, community))}
                    className={`group flex items-center gap-1 rounded-md pr-1 text-[15px] ${highlightInto(category.id) ? 'bg-accent/20 ring-1 ring-accent' : selected ? 'bg-bg-4 text-text-0' : quiet.unread || quiet.mentions > 0 ? 'text-text-0 hover:bg-bg-3' : 'text-text-2 hover:bg-bg-3 hover:text-text-1'}`}>
                    <button type="button" onClick={() => toggleCommunity(community.id)} aria-expanded={open} aria-label={`${open ? t('Collapse') : t('Expand')} ${community.name}`} data-community-toggle className="shrink-0 rounded py-1.5 pl-1.5 pr-0.5 text-[11px] leading-none text-text-2 hover:text-text-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><ChevronDown size={12} className={`transition ${open ? '' : '-rotate-90'}`} aria-hidden /></button>
                    <Link to={communityPath(guildId, community.slug)} onClick={() => setMobilePane('content')} data-community-open-page className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                      <CommunityIcon community={community} />
                      <span className={`min-w-0 flex-1 truncate ${quiet.unread ? 'font-semibold' : ''}`} data-community-name>{community.name}</span>
                    </Link>
                    {quiet.mentions > 0 && <span className="min-w-4 h-4 px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center" data-mention-badge={quiet.mentions}>{quiet.mentions}</span>}
                    {quiet.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-text-0" role="img" aria-label={t('Unread')} data-community-unread />}
                    {canCreate && open && <button type="button" onClick={() => openModal({ kind: 'createChannel', guildId, parentId: category.id })} title={t('Create Channel')} aria-label={t('Create Channel')} data-category-add className="shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 phone:opacity-100 text-text-2 hover:text-text-0"><Plus size={14} /></button>}
                  </div>
                  <div className="ml-3 mt-0.5 space-y-0.5 min-h-1">
                    {kids.filter((c) => open || c.id === channelId).map(row)}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {canCreate && <div><button type="button" onClick={() => openModal({ kind: 'createChannel', guildId })} title={t('Create Channel')} className="w-full flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] text-text-2 hover:bg-bg-3 hover:text-text-1" data-create-category-hint><FolderPlus size={15} /> {t('Create channel or category')}</button></div>}
      </div>
      </div>
      {ctx.menu && <ContextMenu {...ctx.menu} onClose={ctx.close} />}
    </aside>
  )
}

/**
 * Where a drop at `y` lands. Channels: in a category when over its header; otherwise before the first visible row
 * (of any group) whose middle is below the pointer, or at the end of the group the pointer is under. Categories:
 * before the first category header whose middle is below the pointer, else last. `line` is the indicator's offset
 * from the top of the list's content; `key` changes only when the outcome does.
 */
type DropTarget =
  | { kind: 'channel'; parent: string | null; before: string | null; into?: string; line?: number; key: string }
  | { kind: 'category'; before: string | null; line: number; key: string }

function dropTarget(list: HTMLElement, y: number, dragId: string, dragCategory: boolean): DropTarget | null {
  const top = list.getBoundingClientRect().top - list.scrollTop
  const at = (px: number) => Math.round(px - top)
  if (dragCategory) {
    const blocks = [...list.querySelectorAll<HTMLElement>('[data-category]')].filter((b) => b.dataset.category !== dragId && !b.querySelector('[data-community]'))
    for (const b of blocks) {
      const h = (b.querySelector('[data-category-header]') ?? b).getBoundingClientRect()
      if (y < h.top + h.height / 2) return { kind: 'category', before: b.dataset.category!, line: at(b.getBoundingClientRect().top) - 6, key: `c:${b.dataset.category}` }
    }
    const last = blocks.at(-1)
    return { kind: 'category', before: null, line: last ? at(last.getBoundingClientRect().bottom) + 6 : 0, key: 'c:end' }
  }
  let group: string | null = null, below = list.querySelector('[data-channel-group]')?.getBoundingClientRect().top ?? 0
  for (const el of list.querySelectorAll<HTMLElement>('[data-channel-item], [data-category-header]')) {
    const r = el.getBoundingClientRect()
    if (el.hasAttribute('data-category-header')) {
      const cat = el.closest<HTMLElement>('[data-category]')!.dataset.category!
      if (y < r.top) return { kind: 'channel', parent: group, before: null, line: at(below) + 1, key: `g:${group}:end` }
      if (y <= r.bottom) return { kind: 'channel', parent: cat, before: null, into: cat, key: `in:${cat}` }
      group = cat; below = r.bottom
      continue
    }
    if (el.dataset.channelItem === dragId) { below = r.bottom; continue }
    if (y < r.top + r.height / 2) return { kind: 'channel', parent: el.dataset.channelParent || null, before: el.dataset.channelItem!, line: at(r.top) - 1, key: `b:${el.dataset.channelItem}` }
    below = r.bottom
  }
  return { kind: 'channel', parent: group, before: null, line: at(below) + 1, key: `g:${group}:end` }
}

/** A server menu row, like Discord's: the icon at the left, and a checkbox at the right for on/off items. */
function MenuItem({ children, icon, onClick, danger, accent, checked }: { children: React.ReactNode; icon: React.ReactNode; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; danger?: boolean; accent?: boolean; checked?: boolean }) {
  return (
    <button onClick={onClick} role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={checked} className={`group/mi w-full flex items-center gap-2.5 rounded-md px-2.5 py-2 hover:bg-accent hover:text-white ${danger ? 'text-danger' : accent ? 'text-accent' : 'text-text-1'}`}>
      <span className="shrink-0 flex w-4 justify-center" data-menu-icon>{icon}</span>
      <span className="min-w-0 flex-1 text-left">{children}</span>
      {checked !== undefined && (
        <span className={`shrink-0 h-[18px] w-[18px] rounded flex items-center justify-center border ${checked ? 'bg-accent border-accent text-white group-hover/mi:bg-white group-hover/mi:text-accent group-hover/mi:border-white' : 'border-text-2 group-hover/mi:border-white'}`} data-menu-check={checked ? 'on' : 'off'}>
          {checked && <Check size={13} strokeWidth={3} />}
        </span>
      )}
    </button>
  )
}

function CommunityIcon({ community }: { community: CommunitySlim }) {
  return community.icon_url
    ? <img src={community.icon_url} alt="" className="h-5 w-5 shrink-0 rounded object-cover" />
    : <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[9px] font-bold text-white" style={{ background: colorFor(community.id) }}>{initials(community.name)}</span>
}

function Category({ label, open, onToggle, onAdd, onContextMenu, highlight, dragging, dragProps, testid, children }: { label: string; open: boolean; onToggle: () => void; onAdd?: () => void; onContextMenu?: (e: React.MouseEvent<HTMLElement>) => void; highlight?: boolean; dragging?: boolean; dragProps?: object; testid: string; children: React.ReactNode }) {
  const t = useT()
  return (
    <div data-category={testid} data-category-open={open ? '1' : '0'} className={dragging ? 'opacity-40' : ''}>
      <div className={`group flex items-center justify-between rounded pr-1 ${highlight ? 'bg-accent/20 text-text-0 ring-1 ring-accent' : ''} text-[11px] font-bold uppercase tracking-wider text-text-2 hover:text-text-1`} onContextMenu={onContextMenu} data-category-header {...dragProps}>
        <button onClick={onToggle} className="flex items-center gap-0.5 py-1 pl-0.5 min-w-0" data-category-toggle>
          <ChevronDown size={12} className={`shrink-0 transition ${open ? '' : '-rotate-90'}`} /><span className="truncate">{label}</span>
        </button>
        {onAdd && <button onClick={onAdd} title={t('Create Channel')} className="opacity-0 group-hover:opacity-100 phone:opacity-100 hover:text-text-0" data-category-add><Plus size={16} /></button>}
      </div>
      <div className="mt-0.5 space-y-0.5 min-h-1">{children}</div>
    </div>
  )
}

function VoiceParticipants({ channelId, onUserMenu }: { channelId: string; onUserMenu: (e: React.MouseEvent<HTMLElement>, u: { id: string; display_name: string; nickname?: string | null }) => void }) {
  const t = useT()
  const participants = useStore(useShallow((s) => voiceParticipants(s, channelId)))
  const users = useStore((s) => s.users)
  const me = useStore((s) => s.user)
  const speaking = useStore((s) => s.speaking)
  const openModal = useStore((s) => s.openModal)
  const guildId = useStore((s) => s.channels[channelId]?.guild_id ?? '')
  const members = useStore((s) => s.members[guildId])
  if (!participants.length) return null
  return (
    <div className="ml-7 mr-1 mb-1 space-y-0.5">
      {participants.map((p) => {
        const u = users[p.user_id] ?? (me?.id === p.user_id ? me : undefined)
        if (!u) return null
        return (
          <button key={p.user_id} onClick={(e) => openModal({ kind: 'profile', userId: p.user_id, anchor: anchorOf(e) })} onContextMenu={(e) => onUserMenu(e, { id: u.id, display_name: u.display_name, nickname: members?.[p.user_id]?.nickname })} className="w-full flex items-center gap-2 rounded-md px-1.5 py-1 text-sm text-text-1 hover:bg-bg-3 hover:text-text-0 text-left">
            <span className={`rounded-full ${speaking[p.user_id] ? 'ring-2 ring-success' : ''}`}><Avatar user={u} size={22} /></span>
            <StyledName userId={p.user_id} guildId={guildId} className="truncate flex-1">{shownName(u, members?.[p.user_id])}</StyledName>
            {(p.hand_raised_at || p.request_to_speak) && <Hand size={14} className="text-warn" aria-label={t('Raised hand')} data-voice-hand />}
            {p.self_stream && <span className="rounded bg-danger px-1 text-[9px] font-extrabold text-white">{t('LIVE')}</span>}
            {p.self_video && <Video size={14} className="text-text-2" />}
            {/* A moderator's server deafen or mute shows in red; your own choices in grey. */}
            {p.deaf ? <HeadphoneOff size={14} className="text-danger" aria-label={t('Server deafened')} data-server-deaf />
              : p.self_deaf ? <HeadphoneOff size={14} className="text-text-2" />
              : p.mute ? <MicOff size={14} className="text-danger" aria-label={t('Server muted')} data-server-mute />
              : p.self_mute || p.suppress ? <MicOff size={14} className="text-text-2" data-voice-silent={p.suppress ? 'suppressed' : 'self'} /> : null}
          </button>
        )
      })}
    </div>
  )
}

function ChannelRow({ to, icon, name, unread, mentions = 0, muted, locked, count, extra, onSettings, onClick, onContextMenu }: { to: string; icon: React.ReactNode; name: string; unread?: boolean; mentions?: number; muted?: boolean; locked?: boolean; count?: string; extra?: React.ReactNode; onSettings?: () => void; onClick?: () => void; onContextMenu?: (e: React.MouseEvent<HTMLElement>) => void }) {
  const t = useT()
  // Phones: holding a channel opens its menu (with Edit Channel), which is why the row has no gear there.
  const hold = useLongPress((at) => onContextMenu?.({ ...at, preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent<HTMLElement>))
  return (
    <NavLink to={to} {...hold.bind} onClick={(e) => { if (hold.fired()) { e.preventDefault(); return } onClick?.() }} onContextMenu={(e) => { if (hold.isTouch()) { e.preventDefault(); return } onContextMenu?.(e) }} data-channel-row={name} data-muted={muted ? 'true' : undefined} data-unread={unread || mentions > 0 ? 'true' : undefined} data-has-mention={mentions > 0 ? 'true' : undefined} className={({ isActive }) => `group relative flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[15px] ${isActive ? 'bg-bg-4 text-text-0' : unread ? 'text-text-0 hover:bg-bg-3' : 'text-text-2 hover:bg-bg-3 hover:text-text-1'} ${muted ? 'opacity-50' : ''}`}>
      {unread && <span className="absolute -left-2 top-1/2 -translate-y-1/2 h-2 w-1 rounded-r bg-white" />}
      <span className="text-text-2">{icon}</span>
      <span className={`truncate flex-1 ${unread ? 'font-semibold' : ''}`}>{name}</span>
      {extra}
      {count && <span className="shrink-0 rounded bg-bg-0/70 px-1 text-[10px] font-semibold tabular-nums text-text-2" title={t('People in the channel / its limit')} data-user-limit>{count}</span>}
      {locked && <Lock size={12} className="text-text-2 shrink-0" aria-label={t('End-to-end encrypted calls')} data-e2ee-icon />}
      {muted && <BellOff size={13} className="text-text-2 shrink-0" data-muted-icon />}
      {mentions > 0 && <span className="min-w-4 h-4 px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center" data-mention-badge={mentions}>{mentions}</span>}
      {onSettings && <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onSettings() }} className="opacity-0 group-hover:opacity-100 phone:hidden text-text-2 hover:text-text-0" title={t('Edit Channel')}><Settings size={14} /></button>}
    </NavLink>
  )
}


/** "Events" entry above the channels: upcoming count, opens the events modal. */
function EventsRow({ guildId }: { guildId: string }) {
  const t = useT()
  const events = useStore((s) => s.events[guildId])
  const loadEvents = useStore((s) => s.loadEvents)
  const openModal = useStore((s) => s.openModal)
  useEffect(() => { if (!events) loadEvents(guildId) }, [guildId, events, loadEvents])
  const n = events?.length ?? 0
  const live = events?.some((e) => e.status === 'active') ?? false
  return (
    <button type="button" onClick={() => openModal({ kind: 'events', guildId })} className="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-[15px] font-medium text-text-1 hover:bg-bg-3 hover:text-text-0" data-events-row data-events-count={n}>
      <CalendarDays size={18} className={live ? 'text-success' : 'text-text-2'} /><span className="flex-1 text-left">{t('Events')}</span>
      {n > 0 && <span className={`rounded-full px-1.5 text-[11px] font-bold ${live ? 'bg-success text-black' : 'bg-bg-4 text-text-1'}`}>{n}</span>}
    </button>
  )
}

/** "Activity" entry: the server's week at a glance. */
function ActivityRow({ guildId }: { guildId: string }) {
  const t = useT()
  const openModal = useStore((s) => s.openModal)
  return (
    <button type="button" onClick={() => openModal({ kind: 'activity', guildId })} className="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-[15px] font-medium text-text-1 hover:bg-bg-3 hover:text-text-0" data-activity-row>
      <Flame size={18} className="text-text-2" /><span className="flex-1 text-left">{t('Activity')}</span>
    </button>
  )
}
