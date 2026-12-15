import type { DmChannel, User, UserNote } from './types'
import { globalName } from './names'

export const isGroup = (d: Pick<DmChannel, 'kind'>) => d.kind === 'group'

/** A user's name as you see it: your friend nickname for them if you set one. */
export const nameOf = (u: Pick<User, 'id' | 'display_name'> & Partial<Pick<User, 'username'>>, notes?: Record<string, UserNote>) => notes?.[u.id]?.nickname || globalName(u)

/** Display name for a DM row/header: the other person, or the group's name (custom or the members' names). Friend nicknames apply. */
export function dmName(d: DmChannel, users: Record<string, User>, notes?: Record<string, UserNote>): string {
  const rec = d.recipients.map((r) => users[r.id] ?? r)
  // An observed DM (lib/observe.ts) lists both people, since the viewer is neither.
  if (!isGroup(d)) return rec.length > 1 ? rec.map((r) => nameOf(r, notes)).join(' & ') : rec[0] ? nameOf(rec[0], notes) : 'Unknown'
  if (d.name) return d.name
  return rec.length ? rec.map((r) => nameOf(r, notes)).join(', ') : 'Unnamed Group'
}

/** Last visited channel per server, so returning to a server lands where you left it. */
const LAST_KEY = 'parley.lastChannel'
function loadLast(): Record<string, string> { try { return JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}') } catch { return {} } }
export function rememberChannel(guildId: string, channelId: string) {
  try { const m = loadLast(); if (m[guildId] !== channelId) { m[guildId] = channelId; localStorage.setItem(LAST_KEY, JSON.stringify(m)) } } catch { /* ignore */ }
}
export function lastChannel(guildId: string): string | undefined { return loadLast()[guildId] }
