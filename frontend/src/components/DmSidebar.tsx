import { isAssetNameplate, NameplateVideo } from './Nameplate'
import { Eraser, Eye, Inbox, LogOut, MailCheck, Pin, PinOff, Plus, Users, X } from 'lucide-react'
import GroupIcon from './GroupIcon'
import { dmName, isGroup } from '../lib/dm'
import { api } from '../lib/api'
import ContextMenu, { useContextMenu, type MenuEntry } from './ContextMenu'
import { useUserMenu } from './UserContextMenu'
import { NavLink, useMatch, useNavigate } from 'react-router-dom'
import { togglePinned } from '../lib/pins'
import { nameplateClass } from '../lib/cosmetics'
import { isUnread, messageRequests, pendingCount, showsUnread, spamRequests, useStore } from '../store'
import { notifEntries } from './NotifMenu'
import { mutedTarget } from '../lib/notify'
import type { DmChannel } from '../lib/types'
import Avatar from './Avatar'
import { OfficialTag } from './Flair'
import StyledName from './StyledName'
import { useT } from '../lib/i18n'
import { globalName } from '../lib/names'
import { deleteMyMessages } from '../lib/deleteMine'
import { stopObservingDm } from '../lib/observe'

export default function DmSidebar() {
  const t = useT()
  // The open conversation's nameplate keeps playing; the rest play on hover.
  const openId = useMatch('/channels/@me/:channelId')?.params.channelId
  const dms = useStore((s) => s.dms)
  const users = useStore((s) => s.users)
  const notes = useStore((s) => s.notes)
  const readStates = useStore((s) => s.readStates)
  const lastMessageId = useStore((s) => s.lastMessageId)
  const openModal = useStore((s) => s.openModal)
  const setMobilePane = useStore((s) => s.setMobilePane)
  const pending = useStore(pendingCount)
  const markRead = useStore((s) => s.markRead)
  const notifSettings = useStore((s) => s.notifSettings)
  const channels = useStore((s) => s.channels)
  const ctx = useContextMenu()
  const userMenu = useUserMenu(null)
  const pushToast = useStore((s) => s.pushToast)
  const me = useStore((s) => s.user)
  const observing = useStore((s) => s.observing)
  const leave = (id: string, name: string) => openModal({ kind: 'confirm', title: t("Leave '{name}'", { name }), body: t('You will stop receiving messages from this group unless someone adds you back.'), danger: true, confirmLabel: t('Leave Group'),
    action: async () => { try { await api.delete(`/channels/${id}/recipients/${me?.id}`) } catch (e) { pushToast((e as Error).message, 'error') } } })
  const activeId = useStore((s) => s.activeChannelId)
  const upsertChannel = useStore((s) => s.upsertChannel)
  const navigate = useNavigate()
  const pinnedIds = me?.pinned_channels ?? []
  // "Close DM": out of the list until a new message arrives (nothing is deleted).
  const closeDm = async (d: DmChannel) => {
    try { upsertChannel(await api.post<DmChannel>(`/channels/${d.id}/close`)); if (activeId === d.id) navigate('/channels/@me') } catch (e) { pushToast((e as Error).message, 'error') }
  }
  const dmMenu = (d: DmChannel, other: { id: string; display_name: string } | undefined, e: React.MouseEvent<HTMLElement>): MenuEntry[] => [
    { label: t('Mark As Read'), icon: <MailCheck size={16} />, disabled: !isUnread({ readStates, lastMessageId }, d.id), onClick: () => markRead(d.id) },
    { label: pinnedIds.includes(d.id) ? t('Unpin Conversation') : t('Pin Conversation'), icon: pinnedIds.includes(d.id) ? <PinOff size={16} /> : <Pin size={16} />, onClick: () => togglePinned(d.id) },
    ...(!isGroup(d) ? [{ label: t('Close DM'), icon: <X size={16} />, onClick: () => closeDm(d) }] : []),
    'sep',
    ...notifEntries(d.id, 'Conversation', notifSettings),
    'sep',
    { label: t('Delete My Messages'), icon: <Eraser size={16} />, danger: true, onClick: () => void deleteMyMessages({ channel_id: d.id }, dmName(d, users, notes)) },
    ...(isGroup(d)
      ? [{ label: t('Leave Group'), icon: <LogOut size={16} />, danger: true, onClick: () => leave(d.id, dmName(d, users, notes)) }]
      : other ? userMenu(other, e.currentTarget.getBoundingClientRect()) : []),
  ]
  const all = Object.values(dms).filter((d) => (!d.request_state || d.request_state === 'accepted') && (!d.closed || d.id === activeId)).sort((a, b) => (b.last_message_at ?? b.created_at).localeCompare(a.last_message_at ?? a.created_at))
  // Pinned conversations sit on top, in the order they were pinned.
  const pinned = all.filter((d) => pinnedIds.includes(d.id)).sort((a, b) => pinnedIds.indexOf(a.id) - pinnedIds.indexOf(b.id))
  const list = all.filter((d) => !pinnedIds.includes(d.id))
  const hasGroups = Object.values(dms).some((d) => isGroup(d as DmChannel))
  const requests = useStore((s) => messageRequests(s).length)
  const spam = useStore((s) => spamRequests(s).length)

  return (
    <aside aria-label={t('Direct messages')} className="w-[var(--sidebar-w)] tab:w-[224px] phone:w-auto phone:flex-1 min-w-0 shrink-0 bg-bg-1 flex flex-col">
      <div className="h-12 px-2.5 flex items-center border-b border-line">
        <button onClick={() => openModal({ kind: 'newDm' })} className="w-full rounded-md bg-bg-0/60 px-2 py-1.5 text-left text-sm text-text-2 hover:text-text-1">{t('Find or start a conversation')}</button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pt-2" data-dm-list>
        <NavLink to="/channels/@me" end onClick={() => setMobilePane('content')} className={({ isActive }) => `flex items-center gap-3 rounded-md px-2 py-2 text-[15px] font-medium ${isActive ? 'bg-bg-4 text-text-0' : 'text-text-1 hover:bg-bg-3 hover:text-text-0'}`}>
          <Users size={20} /> {t('Friends')}
          {pending > 0 && <span className="ml-auto min-w-5 h-5 px-1 rounded-full bg-danger text-white text-[11px] font-bold flex items-center justify-center">{pending}</span>}
        </NavLink>
        {(requests > 0 || spam > 0) && (
          <NavLink to="/channels/@me/requests" onClick={() => setMobilePane('content')} className={({ isActive }) => `mt-0.5 flex items-center gap-3 rounded-md px-2 py-2 text-[15px] font-medium ${isActive ? 'bg-bg-4 text-text-0' : 'text-text-1 hover:bg-bg-3 hover:text-text-0'}`} data-message-requests={requests}>
            <Inbox size={20} /> {t('Message Requests')}
            {requests > 0 && <span className="ml-auto min-w-5 h-5 px-1 rounded-full bg-danger text-white text-[11px] font-bold flex items-center justify-center">{requests}</span>}
          </NavLink>
        )}
        <div className="mt-4 mb-1 flex items-center justify-between px-2 text-[11px] font-bold uppercase tracking-wider text-text-2">
          <span>{t('Direct Messages')}</span>
          <span className="flex items-center gap-1.5">
            {hasGroups && <button onClick={() => openModal({ kind: 'leaveGroups' })} title={t('Leave group DMs')} className="hover:text-text-0" data-leave-groups-open><LogOut size={14} /></button>}
            <button onClick={() => openModal({ kind: 'newDm' })} title={t('Create DM')} className="hover:text-text-0"><Plus size={16} /></button>
          </span>
        </div>
        {pinned.length > 0 && (
          <div className="mb-2 space-y-0.5" data-pinned-dms>
            <div className="px-2 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-text-2 flex items-center gap-1"><Pin size={11} /> {t('Pinned')}</div>
            {pinned.map((d) => row(d))}
          </div>
        )}
        <div className="space-y-0.5">
          {list.map((d) => row(d))}
          {list.length === 0 && pinned.length === 0 && <p className="px-2 py-4 text-sm text-text-2">{t('No conversations yet. Start one!')}</p>}
        </div>
      </div>
      {ctx.menu && <ContextMenu {...ctx.menu} onClose={ctx.close} />}
    </aside>
  )

  function row(d: DmChannel) {
    // A conversation this instance admin is only observing (lib/observe.ts): its people, an eye, and Stop.
    if (observing[d.id]) return (
      <NavLink key={d.id} to={`/channels/@me/${d.id}`} onClick={() => setMobilePane('content')} data-observed-row={d.id}
        onContextMenu={(e) => ctx.open(e, [{ label: t('Stop observing'), icon: <Eye size={16} />, onClick: () => { void stopObservingDm(d.id).catch(() => {}); if (activeId === d.id) navigate('/channels/@me') } }])}
        className={({ isActive }) => `flex items-center gap-3 rounded-md px-2 py-1.5 ${isActive ? 'bg-bg-4 text-text-0' : 'text-text-2 hover:bg-bg-3 hover:text-text-1'}`}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bg-4 text-text-0"><Eye size={16} /></span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[15px]">{dmName(d, users, notes)}</span>
          <span className="block truncate text-xs text-text-2">{t('Observing')}</span>
        </span>
      </NavLink>
    )
    const group = isGroup(d)
    const other = !group && d.recipients[0] ? { ...d.recipients[0], ...users[d.recipients[0].id] } : undefined
    const unread = showsUnread({ readStates, lastMessageId, channels, dms, notifSettings }, d.id)
    const muted = mutedTarget(notifSettings, d.id)
    return (
      <NavLink key={d.id} to={`/channels/@me/${d.id}`} data-motion-row onClick={() => setMobilePane('content')} onContextMenu={(e) => ctx.open(e, dmMenu(d, other, e))} data-dm-row={group ? d.id : other?.id} data-group-row={group ? d.id : undefined} data-muted={muted ? 'true' : undefined} data-unread={unread ? 'true' : undefined} className={({ isActive }) => `group ${!group && nameplateClass(other?.nameplate) ? `${nameplateClass(other?.nameplate)} np-hover` : ''} ${!group && isAssetNameplate(other?.nameplate) ? 'np-hover relative isolate overflow-hidden' : ''} flex items-center gap-3 rounded-md px-2 py-1.5 ${isActive ? 'bg-bg-4 text-text-0' : unread ? 'text-text-0 hover:bg-bg-3' : 'text-text-2 hover:bg-bg-3 hover:text-text-1'}`}>
        {!group && <NameplateVideo value={other?.nameplate} always={openId === d.id} />}
        {group ? <GroupIcon dm={d} size={32} /> : other ? <Avatar user={other} size={32} presence typingIn={d.id} /> : <div className="h-8 w-8 rounded-full bg-bg-4" />}
        {group ? (
          <span className="min-w-0 flex-1 leading-tight">
            <span className={`block truncate text-[15px] ${unread ? 'font-semibold' : ''}`}>{dmName(d, users, notes)}</span>
            <span className="block truncate text-xs text-text-2">{t('{n} Members', { n: d.recipients.length + 1 })}</span>
          </span>
        ) : other ? (
          <span className="min-w-0 flex-1 leading-tight">
            {other.system ? (
              // The instance's own account, as Discord lists its own: ✓ OFFICIAL by the name, and what it is below.
              <>
                <span className="flex min-w-0 items-center gap-1"><StyledName userId={other.id} className={`truncate text-[15px] ${unread ? 'font-semibold' : ''}`}>{globalName(other)}</StyledName><OfficialTag /></span>
                <span className="block truncate text-xs font-medium text-text-1" data-dm-official>{t('Official Parley Message')}</span>
              </>
            ) : (
              <>
                <StyledName userId={other.id} className={`block truncate text-[15px] ${unread ? 'font-semibold' : ''}`}>{globalName(other)}</StyledName>
                {other.custom_status && <span className="block truncate text-xs text-text-2" data-dm-status>{other.custom_status}</span>}
              </>
            )}
          </span>
        ) : <span className="truncate text-[15px]">{t('Unknown')}</span>}
        {unread && <span className="ml-auto h-2 w-2 rounded-full bg-white" />}
      </NavLink>
    )
  }
}
