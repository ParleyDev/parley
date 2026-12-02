import { describe, expect, it } from 'vitest'
import { effective, shouldNotify, type NotifSetting } from './notify'
import type { Message } from './types'

// A server with a category › channel › thread, as the store holds them.
const channels = {
  cat: { id: 'cat', guild_id: 'g', parent_id: null, kind: 'category' },
  chan: { id: 'chan', guild_id: 'g', parent_id: 'cat', kind: 'text' },
  thr: { id: 'thr', guild_id: 'g', parent_id: 'chan', kind: 'thread' },
}
const later = new Date(Date.now() + 3600e3).toISOString()
const earlier = new Date(Date.now() - 3600e3).toISOString()
const set = (target_id: string, s: Partial<NotifSetting>): NotifSetting => ({ target_id, level: 'default', muted_until: null, suppress_everyone: false, ...s })
const of = (...list: NotifSetting[]) => Object.fromEntries(list.map((s) => [s.target_id, s]))
const msg = { content: 'hi' } as Message
const eff = (settings: Record<string, NotifSetting>, id = 'thr') => effective(settings, channels[id as keyof typeof channels], undefined, channels)

describe('effective: mutes and levels count from everything above', () => {
  it('a muted category mutes the threads under its channels', () => {
    expect(eff(of(set('cat', { muted_until: later }))).muted).toBe(true)
    expect(shouldNotify(eff(of(set('cat', { muted_until: later }))), true, msg, false)).toBe(false)
  })
  it('a mute that has run out no longer counts', () => {
    expect(eff(of(set('cat', { muted_until: earlier }))).muted).toBe(false)
  })
  it('a category on Nothing reaches its threads; the nearest setting wins', () => {
    expect(eff(of(set('cat', { level: 'nothing' }))).level).toBe('nothing')
    expect(eff(of(set('cat', { level: 'nothing' }), set('chan', { level: 'all' }))).level).toBe('all')
    expect(eff(of(set('cat', { level: 'all' }), set('thr', { level: 'mentions' }))).level).toBe('mentions')
  })
  it('a muted server mutes everything in it; nothing set means the server default', () => {
    expect(eff(of(set('g', { muted_until: later }))).muted).toBe(true)
    expect(effective({}, channels.thr, { g: { default_notifications: 'mentions' } } as never, channels).level).toBe('mentions')
  })
  it('suppressing @everyone on the category reaches its threads', () => {
    expect(eff(of(set('cat', { suppress_everyone: true }))).suppressEveryone).toBe(true)
  })
  it('without the channel list it still follows the parent (older callers)', () => {
    expect(effective(of(set('chan', { muted_until: later })), channels.thr).muted).toBe(true)
  })
  it('a parent loop ends', () => {
    const loop = { a: { id: 'a', guild_id: 'g', parent_id: 'b' }, b: { id: 'b', guild_id: 'g', parent_id: 'a' } }
    expect(effective({}, loop.a, undefined, loop).level).toBe('all')
  })
})
