import { useEffect, useState } from 'react'
import { Eye, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { startObservingDm } from '../lib/observe'
import { api } from '../lib/api'
import { useStore } from '../store'
import { useT } from '../lib/i18n'
import { globalName } from '../lib/names'

interface Person { id: string; username: string; display_name: string; avatar_url: string | null; count: number }
interface Places {
  servers: { id: string; name: string; icon_url: string | null; count: number }[]
  conversations: { id: string; kind: string; name: string; participants: Person[] }[]
}

/**
 * Where an account has written: the servers (with its message count in each) and every DM and group chat it's in or wrote
 * in, with each participant's count. Any message set here can be deleted: this account's in a server, or anyone's in a
 * conversation, the other side of a DM included. Names and counts only, never content.
 */
export default function MessagePlaces({ user, onChange }: { user: { id: string; username: string; display_name: string }; onChange?: () => void }) {
  const userId = user.id
  const me = useStore((s) => s.user?.id)
  const t = useT()
  const openModal = useStore((s) => s.openModal)
  const pushToast = useStore((s) => s.pushToast)
  const [data, setData] = useState<Places | null>(null)
  const navigate = useNavigate()
  // Read a conversation without joining it (lib/observe.ts): nobody in it is told; the session is logged.
  const observe = async (channelId: string) => { try { await startObservingDm(channelId); navigate(`/channels/@me/${channelId}`) } catch (e) { pushToast((e as Error).message, 'error') } }
  const load = async () => { try { setData(await api.get<Places>(`/admin/users/${userId}/message-places`)) } catch (e) { pushToast((e as Error).message, 'error'); setData({ servers: [], conversations: [] }) } }
  useEffect(() => { setData(null); load() }, [userId]) // eslint-disable-line react-hooks/exhaustive-deps

  const remove = (author: { id: string; username: string; display_name: string }, count: number, where: string, scope: { guild_id: string } | { channel_id: string }) => openModal({
    kind: 'confirm', danger: true, confirmLabel: t('Delete Messages'),
    title: t("Delete @{username}'s messages", { username: author.username }),
    body: t('This deletes all {n} messages {name} sent in {where}. Everyone else\'s messages stay. This cannot be undone.', { n: count.toLocaleString(), name: globalName(author), where }),
    action: async () => {
      try { const r = await api.post<{ deleted: number }>(`/admin/users/${author.id}/messages/delete`, scope); pushToast(t('{n} messages deleted', { n: r.deleted })); load(); onChange?.() } catch (e) { pushToast((e as Error).message, 'error') }
    },
  })

  if (!data) return <p className="mt-3 text-sm text-text-2">{t('Loading…')}</p>
  const convName = (c: Places['conversations'][number]) => {
    const others = c.participants.filter((p) => p.id !== userId).map((p) => globalName(p))
    if (c.kind === 'dm') return others.length ? t('DM with {name}', { name: others[0] }) : t('Direct message')
    return c.name || others.join(', ') || t('Group chat')
  }
  const btn = (onClick: () => void, disabled: boolean, testid: string) => (
    <button type="button" className="btn-ghost py-1 text-xs text-danger disabled:opacity-40" disabled={disabled} onClick={onClick} data-admin-place-delete={testid}><Trash2 size={14} /> {t('Delete')}</button>
  )
  return (
    <div className="mt-3 space-y-4" data-admin-message-places>
      <section className="rounded-xl border border-line bg-bg-1 overflow-hidden">
        <h3 className="px-3 py-2 border-b border-line text-xs font-bold uppercase tracking-wider text-text-2">{t('Servers ({n})', { n: data.servers.length })}</h3>
        {data.servers.length === 0 && <p className="p-4 text-sm text-text-2">{t('No messages in any server.')}</p>}
        {data.servers.map((g) => (
          <div key={g.id} className="px-3 py-2 border-t border-line first:border-t-0 text-sm flex items-center gap-3" data-admin-place-server={g.id}>
            <span className="truncate flex-1">{g.name}</span>
            <span className="text-xs text-text-2 tabular-nums" data-admin-place-count>{t('{n} messages', { n: g.count.toLocaleString() })}</span>
            {btn(() => remove(user, g.count, g.name, { guild_id: g.id }), g.count === 0, `server:${g.id}`)}
          </div>
        ))}
      </section>
      <section className="rounded-xl border border-line bg-bg-1 overflow-hidden">
        <h3 className="px-3 py-2 border-b border-line text-xs font-bold uppercase tracking-wider text-text-2">{t('DMs and group chats ({n})', { n: data.conversations.length })}</h3>
        {data.conversations.length === 0 && <p className="p-4 text-sm text-text-2">{t('No DMs or group chats.')}</p>}
        {data.conversations.map((c) => (
          <div key={c.id} className="px-3 py-2 border-t border-line first:border-t-0 text-sm" data-admin-place-conversation={c.id}>
            <div className="flex items-center gap-3">
              <span className="font-semibold truncate flex-1">{convName(c)}</span>
              {!c.participants.some((p) => p.id === me) && <button type="button" className="btn-ghost py-1 text-xs" onClick={() => void observe(c.id)} title={t('Open this conversation read-only without joining. Nobody in it is told; every session is logged.')} data-admin-observe-dm={c.id}><Eye size={14} /> {t('Observe')}</button>}
            </div>
            {c.participants.map((p) => (
              <div key={p.id} className="flex items-center gap-3 pl-3 py-0.5" data-admin-place-person={p.id}>
                <span className="truncate flex-1">{globalName(p)} <span className="text-text-2">@{p.username}</span></span>
                <span className="text-xs text-text-2 tabular-nums" data-admin-place-count>{t('{n} messages', { n: p.count.toLocaleString() })}</span>
                {btn(() => remove(p, p.count, convName(c), { channel_id: c.id }), p.count === 0, `${c.id}:${p.id}`)}
              </div>
            ))}
          </div>
        ))}
      </section>
    </div>
  )
}
