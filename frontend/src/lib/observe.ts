import { api } from './api'
import { useStore } from '../store'
import type { Channel, DmChannel, Emoji, Guild, Role, Sticker, VoiceState } from './types'

/**
 * An instance admin viewing a server, DM or group chat read-only without joining it (backend routes/admin_observe.rs).
 * `observing` in the store is keyed by the server's id, or by the conversation's channel id.
 */
interface Snapshot { guild_id: string; expires_at: string; guild: Guild; channels: Channel[]; roles: Role[]; emojis: Emoji[]; stickers: Sticker[]; voice_states: VoiceState[] }
interface DmSnapshot { channel_id: string; expires_at: string; channel: DmChannel }
/** A running session, as READY and `GET /admin/observations` list them. */
export interface Observation { guild_id?: string; channel_id?: string; expires_at: string }
export const observationId = (o: Observation) => (o.guild_id ?? o.channel_id)!

function apply(o: Snapshot) {
  const s = useStore.getState()
  s.setObserving(o.guild_id, o.expires_at)
  s.upsertGuild({ ...o.guild, channels: o.channels, roles: o.roles, emojis: o.emojis, stickers: o.stickers })
  s.mergeVoiceStates(o.voice_states)
}

function applyDm(o: DmSnapshot) {
  const s = useStore.getState()
  s.setObserving(o.channel_id, o.expires_at)
  s.upsertChannel(o.channel)
}

/** Starts (or extends) observing a server and loads it. Returns the first text channel to open, if any. */
export async function startObserving(guildId: string, note = ''): Promise<string | null> {
  const o = await api.post<Snapshot>(`/admin/guilds/${guildId}/observe`, { note })
  apply(o)
  return o.channels.find((c) => c.kind === 'text')?.id ?? null
}

/** Starts (or extends) observing a DM or group chat and loads it into the DM list. */
export async function startObservingDm(channelId: string, note = ''): Promise<void> {
  applyDm(await api.post<DmSnapshot>(`/admin/channels/${channelId}/observe`, { note }))
}

export async function stopObserving(guildId: string) {
  try { await api.delete(`/admin/guilds/${guildId}/observe`) } finally { dropObserved(guildId) }
}

export async function stopObservingDm(channelId: string) {
  try { await api.delete(`/admin/channels/${channelId}/observe`) } finally { dropObserved(channelId) }
}

/** The session ended (here, on another device, or it ran out): the server or conversation leaves this client. */
export function dropObserved(id: string) {
  const s = useStore.getState()
  if (!s.observing[id]) return
  s.setObserving(id, null)
  if (s.guilds[id]) { if (!s.members[id]?.[s.user?.id ?? '']) s.removeGuild(id) }
  else if (s.dms[id]) s.removeChannel(id)
}

/** After READY, or when a session starts on another device: load what is being observed (doesn't extend it). */
export async function loadObserved(list: Observation[]) {
  for (const o of list) {
    const s = useStore.getState()
    const id = observationId(o)
    if (s.observing[id] && (s.guilds[id] || s.dms[id])) { s.setObserving(id, o.expires_at); continue }
    try {
      if (o.guild_id) apply(await api.get<Snapshot>(`/admin/guilds/${o.guild_id}/observe`))
      else applyDm(await api.get<DmSnapshot>(`/admin/channels/${o.channel_id}/observe`))
    } catch { /* ended meanwhile */ }
  }
}
