import { ChevronDown, ChevronLeft, Compass, Hash, Users } from 'lucide-react'
import { CropLayer } from '../components/CropImg'
import CropImg from '../components/CropImg'
import { bgUrl } from '../lib/crop'
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import MessageItem from '../components/MessageItem'
import SplitLayout, { useShowContent } from '../components/SplitLayout'
import { MobileBack } from '../components/HeaderBits'
import { api } from '../lib/api'
import { renderMarkdown } from '../lib/markdown'
import type { Listing } from '../lib/discover'
import { formatDateDivider, sameDay, colorFor, initials } from '../lib/format'
import type { Channel, Guild, Message } from '../lib/types'
import { useStore } from '../store'
import { markJoined } from '../lib/welcome'
import { useT } from '../lib/i18n'

interface PreviewCommunity { id: string; name: string; icon_url: string | null }
interface PreviewCategory { id: string; name: string; position: number; community?: PreviewCommunity | null }
interface Preview { guild: Guild; channels: Channel[]; categories?: PreviewCategory[]; listing: Listing | null; joined: boolean }
interface ChannelGroup { category: PreviewCategory | null; channels: Channel[] }

/**
 * The public channels as the server's own list has them: those outside a category, then each category's, and the
 * categories that back a community apart, for the Communities section (a server with a "chat" and "media" in each of
 * a hundred communities would otherwise read as one long run of repeats).
 */
function groupChannels(pv: Preview): { plain: ChannelGroup[]; communities: ChannelGroup[] } {
  const byPos = (a: { position: number }, b: { position: number }) => a.position - b.position
  const cats = [...(pv.categories ?? [])].sort(byPos)
  const known = new Set(cats.map((c) => c.id))
  const loose = pv.channels.filter((c) => !c.parent_id || !known.has(c.parent_id)).sort(byPos)
  const of = (category: PreviewCategory): ChannelGroup => ({ category, channels: pv.channels.filter((c) => c.parent_id === category.id).sort(byPos) })
  const some = (g: ChannelGroup) => g.channels.length > 0
  return {
    plain: [{ category: null, channels: loose }, ...cats.filter((c) => !c.community).map(of)].filter(some),
    communities: cats.filter((c) => c.community).map(of).filter(some),
  }
}

function CommunityIcon({ community }: { community: PreviewCommunity }) {
  return community.icon_url
    ? <CropImg src={community.icon_url} alt="" className="h-5 w-5 shrink-0 rounded object-cover" />
    : <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[9px] font-bold text-white" style={{ background: colorFor(community.id) }}>{initials(community.name)}</span>
}

/**
 * Discord's server preview: a non-member can browse the public channels and read history, with a
 * "preview mode" bar in place of the composer. Members are sent to the real server view.
 */
export default function GuildPreviewPage() {
  const t = useT()
  const { guildId = '', channelId } = useParams()
  const navigate = useNavigate()
  const member = useStore((s) => !!s.guilds[guildId])
  const upsertGuild = useStore((s) => s.upsertGuild)
  const pushToast = useStore((s) => s.pushToast)
  const [pv, setPv] = useState<Preview | null | undefined>(undefined)
  const [joining, setJoining] = useState(false)
  const showContent = useShowContent()
  // Ordinary categories start open and communities folded, as in the server's own list; this holds the ones toggled.
  const [toggled, setToggled] = useState<Set<string>>(new Set())
  useEffect(() => { api.get<Preview>(`/discover/${guildId}/preview`).then(setPv).catch(() => setPv(null)) }, [guildId])
  const groups = useMemo(() => (pv ? groupChannels(pv) : { plain: [], communities: [] }), [pv])
  if (member) return <Navigate to={`/channels/${guildId}`} replace />
  if (pv === null) return <Navigate to="/discover" replace />
  const channel = pv?.channels.find((c) => c.id === channelId) ?? (groups.plain[0] ?? groups.communities[0])?.channels[0]
  const toggle = (id: string) => setToggled((f) => { const n = new Set(f); if (!n.delete(id)) n.add(id); return n })
  const channelRow = (c: Channel) => (
    <button key={c.id} type="button" onClick={() => { navigate(`/discover/${guildId}/${c.id}`); showContent() }} data-preview-channel={c.name} className={`w-full flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[15px] text-left ${c.id === channel?.id ? 'bg-bg-4 text-text-0' : 'text-text-2 hover:bg-bg-3 hover:text-text-1'}`}>
      <Hash size={18} className="text-text-2" /><span className="truncate">{c.name}</span>
    </button>
  )
  if (pv && channel && channel.id !== channelId) return <Navigate to={`/discover/${guildId}/${channel.id}`} replace />
  const join = async () => {
    setJoining(true)
    try { const g = await api.post<Guild & { channels: Channel[]; landing_channel_id?: string }>(`/discover/${guildId}/join`, {}); upsertGuild(g); markJoined(g.id); pushToast(t('Welcome to {name}!', { name: g.name })); navigate(g.landing_channel_id ? `/channels/${g.id}/${g.landing_channel_id}` : `/channels/${g.id}`) } catch (e) { pushToast((e as Error).message, 'error'); setJoining(false) }
  }
  return (
    <SplitLayout defaultPane="content" testid={{ 'data-guild-preview': guildId }} sidebar={
          <aside className="w-[var(--sidebar-w)] tab:w-[224px] phone:flex-1 shrink-0 bg-bg-1 flex flex-col">
            {pv ? (
              <>
                {pv.guild.banner_url ? (
                  <div className="relative isolate h-[135px] bg-cover bg-center" style={{ backgroundImage: bgUrl(pv.guild.banner_url) }}>
                    <CropLayer url={pv.guild.banner_url} />
                    <div className="absolute inset-x-0 top-0 h-12 px-4 flex items-center font-bold text-white bg-gradient-to-b from-black/60 to-transparent drop-shadow truncate">{pv.guild.name}</div>
                  </div>
                ) : <div className="h-12 px-4 flex items-center font-bold border-b border-line truncate">{pv.guild.name}</div>}
                <div className="px-4 py-3 border-b border-line flex items-center gap-2 text-xs text-text-2" data-preview-badge><Compass size={14} /> {t('Previewing from Discover')}</div>
                <div className="flex-1 overflow-y-auto px-2 pt-3">
                  {groups.plain.map(({ category, channels }) => {
                    const shut = !!category && toggled.has(category.id)
                    return (
                      <div key={category?.id ?? 'loose'} className="mb-3" data-preview-category={category?.name ?? ''}>
                        {category
                          ? <button type="button" onClick={() => toggle(category.id)} aria-expanded={!shut}
                              className="flex w-full items-center gap-0.5 px-1 mb-1 text-[11px] font-bold uppercase tracking-wider text-text-2 hover:text-text-1" data-preview-category-toggle>
                              <ChevronDown size={12} className={`shrink-0 transition-transform ${shut ? '-rotate-90' : ''}`} /><span className="truncate">{category.name}</span>
                            </button>
                          : <div className="px-1 mb-1 text-[11px] font-bold uppercase tracking-wider text-text-2">{t('Text Channels')}</div>}
                        {/* A folded category still shows the channel being read, as the server's own list does. */}
                        <div className="space-y-0.5">{channels.filter((c) => !shut || c.id === channel?.id).map(channelRow)}</div>
                      </div>
                    )
                  })}
                  {groups.communities.length > 0 && (
                    <div className="mb-3 space-y-0.5" data-preview-communities>
                      <div className="px-1 mb-1 text-[11px] font-bold uppercase tracking-wider text-text-2">{t('Communities')} · {groups.communities.length}</div>
                      {groups.communities.map(({ category, channels }) => {
                        const community = category!.community!
                        const open = toggled.has(category!.id)
                        return (
                          <div key={category!.id} data-preview-community={community.name}>
                            <button type="button" onClick={() => toggle(category!.id)} aria-expanded={open} data-preview-community-toggle
                              className={`flex w-full items-center gap-1.5 rounded-md py-1.5 pl-1.5 pr-2 text-left text-[15px] ${channels.some((c) => c.id === channel?.id) ? 'text-text-0' : 'text-text-2 hover:bg-bg-3 hover:text-text-1'}`}>
                              <ChevronDown size={12} className={`shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden />
                              <CommunityIcon community={community} /><span className="min-w-0 flex-1 truncate">{community.name}</span>
                            </button>
                            <div className="ml-3 space-y-0.5">{channels.filter((c) => open || c.id === channel?.id).map(channelRow)}</div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                  {pv.channels.length === 0 && <p className="px-2 py-4 text-sm text-text-2">{t('This server has no public channels to preview.')}</p>}
                </div>
              </>
            ) : <div className="p-4 text-sm text-text-2">{t('Loading…')}</div>}
          </aside>
    }>
        <header className="h-12 shrink-0 px-4 phone:px-2 flex items-center gap-2 border-b border-line shadow-sm">
          <MobileBack />
          <button type="button" onClick={() => navigate('/discover')} className="h-8 w-8 -ml-2 phone:ml-0 rounded-md flex items-center justify-center text-text-2 hover:bg-bg-3 hover:text-text-0" title={t('Back to Discover')}><ChevronLeft size={20} /></button>
          {channel ? <><Hash size={22} className="text-text-2 shrink-0" /><span className="font-bold truncate">{channel.name}</span>{channel.topic && <><span className="mx-2 h-6 w-px bg-line" /><span className="text-sm text-text-2 truncate">{channel.topic}</span></>}</> : <span className="font-bold">{t('Preview')}</span>}
          {pv?.listing && <span className="ml-auto flex items-center gap-3 text-xs text-text-2 phone:hidden"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-success" />{t('{n} Online', { n: pv.listing.online_count.toLocaleString() })}</span><span className="flex items-center gap-1.5"><Users size={12} />{t('{n} Members', { n: pv.listing.member_count.toLocaleString() })}</span></span>}
        </header>
        {pv?.guild.rules && (
          <details className="shrink-0 mx-4 mt-3 rounded-xl border border-line bg-bg-1 px-4 py-2 text-sm" data-preview-rules>
            <summary className="cursor-pointer font-semibold">{t('Server rules')}{pv.guild.rules_required ? ` ${t('(accepting them is required to chat)')}` : ''}</summary>
            <div className="msg-content mt-2 text-text-1 max-h-40 overflow-y-auto">{renderMarkdown(pv.guild.rules)}</div>
          </details>
        )}
        {pv && channel ? <PreviewMessages guildId={guildId} channel={channel} guild={pv.guild} /> : <div className="flex-1" />}
        <div className="shrink-0 m-4 mt-0 rounded-xl bg-bg-1 border border-line px-4 py-3 flex items-center gap-4 phone:flex-col phone:items-stretch" data-preview-bar>
          <span className="h-10 w-10 rounded-xl overflow-hidden flex items-center justify-center text-white font-bold shrink-0" style={{ background: pv?.guild.icon_url ? undefined : colorFor(guildId) }}>{pv?.guild.icon_url ? <CropImg src={pv.guild.icon_url} alt="" className="h-full w-full object-cover" /> : initials(pv?.guild.name ?? '?')}</span>
          <div className="min-w-0 flex-1">
            <div className="font-bold">{t('You are currently in preview mode.')}</div>
            <div className="text-sm text-text-2">{t('Join this server to start chatting')}{pv?.listing?.description ? ` — ${pv.listing.description}` : '.'}{pv?.guild.rules_required ? ` ${t('You will be asked to accept its rules first.')}` : ''}</div>
          </div>
          <button type="button" onClick={join} disabled={joining || !pv} className="btn-primary bg-success hover:bg-success/80 text-black whitespace-nowrap phone:justify-center" data-preview-join>{joining ? t('Joining…') : t('Join {name}', { name: pv?.guild.name ?? t('Server') })}</button>
        </div>
    </SplitLayout>
  )
}

function PreviewMessages({ guildId, channel, guild }: { guildId: string; channel: Channel; guild: Guild }) {
  const t = useT()
  const me = useStore((s) => s.user)
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    setMessages(null)
    api.get<Message[]>(`/discover/${guildId}/channels/${channel.id}/messages`).then((ms) => { setMessages(ms); setMore(ms.length >= 50) }).catch(() => setMessages([]))
  }, [guildId, channel.id])
  useEffect(() => { const el = document.querySelector('[data-preview-scroll]'); if (el && messages) el.scrollTop = el.scrollHeight }, [messages])
  const loadMore = async () => {
    if (!messages?.length || loading) return
    setLoading(true)
    try { const older = await api.get<Message[]>(`/discover/${guildId}/channels/${channel.id}/messages?before=${messages[0].id}`); setMessages([...older, ...messages]); setMore(older.length >= 50) } catch { /* ignore */ } finally { setLoading(false) }
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto" data-preview-scroll>
      {messages === null && <p className="p-4 text-sm text-text-2">{t('Loading…')}</p>}
      {messages && (
        <>
          {more ? <div className="p-3 text-center"><button type="button" onClick={loadMore} disabled={loading} className="btn-ghost">{loading ? t('Loading…') : t('Load older messages')}</button></div> : (
            <div className="px-4 pt-12 pb-4">
              <div className="h-16 w-16 rounded-full bg-bg-4 flex items-center justify-center text-text-1"><Hash size={34} /></div>
              <h1 className="mt-3 text-3xl font-extrabold">{t('Welcome to #{name}!', { name: channel.name })}</h1>
              <p className="text-text-2">{t('This is the start of the #{name} channel in {guild}.', { name: channel.name, guild: guild.name })}</p>
            </div>
          )}
          {messages.map((m, i) => {
            const prev = messages[i - 1]
            const newDay = !prev || !sameDay(prev.created_at, m.created_at)
            const grouped = !!prev && !newDay && prev.author.id === m.author.id && !m.reply_to
            return (
              <div key={m.id}>
                {newDay && <div className="mx-4 my-3 flex items-center"><div className="h-px flex-1 bg-line" /><span className="px-2 text-[11px] font-semibold text-text-2">{formatDateDivider(m.created_at)}</span><div className="h-px flex-1 bg-line" /></div>}
                <MessageItem message={m} grouped={grouped} isOwn={m.author.id === me?.id} onReply={() => {}} replyTarget={m.reply_to ? messages.find((x) => x.id === m.reply_to) ?? null : null} />
              </div>
            )
          })}
          {messages.length === 0 && <p className="px-4 pb-6 text-sm text-text-2">{t('No messages here yet.')}</p>}
        </>
      )}
    </div>
  )
}
