import { api } from './api'
import { useStore } from '../store'
import type { Channel, Emoji, Guild, Role, Sticker, VoiceState } from './types'

/** An instance admin viewing a server read-only without joining it (backend routes/admin_observe.rs). */
interface Snapshot { guild_id: string; expires_at: string; guild: Guild; channels: Channel[]; roles: Role[]; emojis: Emoji[]; stickers: Sticker[]; voice_states: VoiceState[] }

function apply(o: Snapshot) {
  const s = useStore.getState()
  s.setObserving(o.guild_id, o.expires_at)
  s.upsertGuild({ ...o.guild, channels: o.channels, roles: o.roles, emojis: o.emojis, stickers: o.stickers })
  s.mergeVoiceStates(o.voice_states)
}

/** Starts (or extends) observing a server and loads it. Returns the first text channel to open, if any. */
export async function startObserving(guildId: string, note = ''): Promise<string | null> {
  const o = await api.post<Snapshot>(`/admin/guilds/${guildId}/observe`, { note })
  apply(o)
  return o.channels.find((c) => c.kind === 'text')?.id ?? null
}

export async function stopObserving(guildId: string) {
  try { await api.delete(`/admin/guilds/${guildId}/observe`) } finally { dropObserved(guildId) }
}

/** The session ended (here, on another device, or it ran out): the server leaves this client. */
export function dropObserved(guildId: string) {
  const s = useStore.getState()
  if (!s.observing[guildId]) return
  s.setObserving(guildId, null)
  if (!s.members[guildId]?.[s.user?.id ?? '']) s.removeGuild(guildId)
}

/** After READY, or when a session starts on another device: load servers being observed (doesn't extend them). */
export async function loadObserved(list: { guild_id: string; expires_at: string }[]) {
  for (const { guild_id, expires_at } of list) {
    const s = useStore.getState()
    if (s.observing[guild_id] && s.guilds[guild_id]) { s.setObserving(guild_id, expires_at); continue }
    try { apply(await api.get<Snapshot>(`/admin/guilds/${guild_id}/observe`)) } catch { /* ended meanwhile */ }
  }
}
