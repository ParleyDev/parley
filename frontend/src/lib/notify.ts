import type { Channel, DmChannel, Guild, Message } from './types'

export type NotifLevel = 'default' | 'all' | 'mentions' | 'nothing'
export interface NotifSetting { target_id: string; level: NotifLevel; muted_until: string | null; suppress_everyone: boolean; suppress_roles?: boolean; mobile_push?: boolean; suppress_highlights?: boolean; mute_events?: boolean }
export interface Effective { level: 'all' | 'mentions' | 'nothing'; muted: boolean; suppressEveryone: boolean; suppressRoles: boolean }

const isMuted = (s?: NotifSetting) => !!s?.muted_until && new Date(s.muted_until).getTime() > Date.now()

/** Channel setting overrides its category's (or a thread's parent channel's), which overrides the server's, which
 *  falls back to the server's default for members (`guilds`, when given); DMs default to all messages. */
export function effective(settings: Record<string, NotifSetting>, channel: (Pick<Channel | DmChannel, 'id' | 'guild_id'> & { parent_id?: string | null; kind?: string }) | undefined, guilds?: Record<string, Guild>, channels?: Record<string, Pick<Channel, 'parent_id'>>): Effective {
  if (!channel) return { level: 'all', muted: false, suppressEveryone: false, suppressRoles: false }
  // The channel and everything above it, nearest first: a thread's channel, then that channel's category (`channels`
  // looks further up than the parent). A setting of its own wins; without one, the nearest above it; then the server.
  const chain: NotifSetting[] = []
  const seen = new Set<string>()
  for (let id: string | null | undefined = channel.id, next = channel.parent_id; id && !seen.has(id) && seen.size < 8; ) {
    seen.add(id)
    const s = settings[id]; if (s) chain.push(s)
    id = next; next = id ? channels?.[id]?.parent_id : null
  }
  const g = channel.guild_id ? settings[channel.guild_id] : undefined
  const serverDefault = (channel.guild_id && guilds?.[channel.guild_id]?.default_notifications) || 'all'
  const set = chain.find((s) => s.level && s.level !== 'default')
  const level = (set ? set.level : g?.level && g.level !== 'default' ? g.level : serverDefault) as Effective['level']
  const all = g ? [...chain, g] : chain
  return { level, muted: all.some(isMuted), suppressEveryone: all.some((s) => s.suppress_everyone), suppressRoles: all.some((s) => !!s.suppress_roles) }
}

export const mutedTarget = (settings: Record<string, NotifSetting>, id: string) => isMuted(settings[id])

/** Should this incoming message raise a desktop notification? */
export function shouldNotify(e: Effective, mentioned: boolean, m: Message, isDm: boolean): boolean {
  if (e.muted || e.level === 'nothing') return false
  if (isDm) return true
  if (e.level === 'mentions') return mentioned
  return !!(m.content || m.attachments?.length || m.sticker)
}

export const MUTE_OPTIONS: { label: string; minutes: number }[] = [
  { label: 'For 15 Minutes', minutes: 15 }, { label: 'For 1 Hour', minutes: 60 }, { label: 'For 8 Hours', minutes: 480 }, { label: 'For 24 Hours', minutes: 1440 }, { label: 'Until I turn it back on', minutes: 0 },
]
export const LEVEL_LABELS: Record<Exclude<NotifLevel, 'default'>, string> = { all: 'All Messages', mentions: 'Only @mentions', nothing: 'Nothing' }
