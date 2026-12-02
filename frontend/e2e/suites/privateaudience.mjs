// Messages reach only the people who can read their channel, over the live connection too. Event notifications
// (Admin Console → Notifications) and other posts by the Parley account into a private channel — one whose category
// hides it, or with its own overwrite — must not be sent to the rest of the server, or their apps ping and notify for
// messages they can't see. Regular messages, edits and deletes in such channels are checked the same way.
import { B, S, reg, call, ok, finish, adminToken } from '../lib.mjs'

const WS = B.replace(/^http/, 'ws').replace(/\/api$/, '') + '/ws'
const live = (token) => new Promise((resolve) => {
  const ws = new WebSocket(`${WS}?token=${token}`); const events = []
  ws.onmessage = (e) => { const ev = JSON.parse(e.data); events.push(ev); if (ev.t === 'READY') resolve({ ws, events }) }
  ws.onerror = () => resolve({ ws: null, events }); ws.onclose = () => resolve({ ws: null, events })
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const got = (sock, t, cid) => sock.events.filter((e) => e.t === t && (e.d?.message?.channel_id ?? e.d?.channel_id) === cid)
const until = async (f, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(100) } return f() }

const admin = await adminToken()
const member = await reg('plainmember')
const routes = (body) => call(admin.token, 'PUT', '/admin/event-routes', body)
const clear = () => routes(Object.fromEntries(['users', 'servers', 'safety', 'console'].map((c) => [c, { channel_id: null, webhook_url: '' }])))
await clear()

const g = await call(admin.token, 'POST', '/guilds', { name: `Audience ${S}` })
const lobby = g.channels.find((c) => c.kind === 'text')
const inv = await call(admin.token, 'POST', `/guilds/${g.id}/invites`, {})
await call(member.token, 'POST', `/invites/${inv.code}`)
// Like Admin Corner: a category @everyone can't view, and a channel under it that inherits that (no overwrites of its own).
const corner = await call(admin.token, 'POST', `/guilds/${g.id}/channels`, { name: 'Admin Corner', kind: 'category' })
await call(admin.token, 'PUT', `/channels/${corner.id}/permissions/${g.id}`, { kind: 'role', allow: 0, deny: 1024 })
const events = await call(admin.token, 'POST', `/guilds/${g.id}/channels`, { name: 'system-events', kind: 'text', parent_id: corner.id })
// And a top-level channel hidden by its own overwrite.
const ops = await call(admin.token, 'POST', `/guilds/${g.id}/channels`, { name: 'ops', kind: 'text' })
await call(admin.token, 'PUT', `/channels/${ops.id}/permissions/${g.id}`, { kind: 'role', allow: 0, deny: 1024 })
ok('the channel under the category inherits its permissions', (await call(member.token, 'GET', `/guilds/${g.id}/channels`)).every((c) => c.id !== events.id && c.id !== ops.id))

const sa = await live(admin.token), sm = await live(member.token)
ok('both are connected', !!sa.ws && !!sm.ws)

console.log('-- event notifications')
await routes({ users: { channel_id: events.id }, console: { channel_id: ops.id } })
await reg('newcomer')   // posts "New account" to the users channel
ok('the admin gets the post in a channel synced to a private category', await until(() => got(sa, 'MESSAGE_CREATE', events.id).length >= 1))
await sleep(500)
ok("a member who can't see it isn't sent it", got(sm, 'MESSAGE_CREATE', events.id).length === 0, JSON.stringify(got(sm, 'MESSAGE_CREATE', events.id).map((e) => e.d.message.content)))
await routes({ servers: { channel_id: ops.id } })
await call(member.token, 'POST', '/guilds', { name: `Another ${S}` })  // "New server" to the servers channel
ok('the admin gets the post in a channel with its own overwrite', await until(() => got(sa, 'MESSAGE_CREATE', ops.id).length >= 1))
await sleep(500)
ok("and the member isn't sent that either", got(sm, 'MESSAGE_CREATE', ops.id).length === 0)

console.log('-- ordinary messages')
const m = await call(admin.token, 'POST', `/channels/${events.id}/messages`, { content: `private ${S}` })
await call(admin.token, 'PATCH', `/channels/${events.id}/messages/${m.id}`, { content: `private, edited ${S}` })
await call(admin.token, 'DELETE', `/channels/${events.id}/messages/${m.id}`)
const pub = await call(admin.token, 'POST', `/channels/${lobby.id}/messages`, { content: `hello ${S}` })
ok('the member still gets messages in channels they can see', await until(() => got(sm, 'MESSAGE_CREATE', lobby.id).some((e) => e.d.message.id === pub.id)))
const leaked = sm.events.filter((e) => JSON.stringify(e.d ?? '').includes(events.id) || JSON.stringify(e.d ?? '').includes(ops.id)).map((e) => `${e.t}${e.d?.message?.content ? `: ${e.d.message.content.slice(0, 40)}` : ''}`)
ok('but no message, edit or delete from the private one', ['MESSAGE_CREATE', 'MESSAGE_UPDATE', 'MESSAGE_DELETE'].every((t) => got(sm, t, events.id).length === 0), leaked.join(' | '))
ok('and nothing at all that names a private channel', leaked.length === 0, leaked.join(' | '))

await clear()
for (const s of [sa, sm]) s.ws?.close()
await call(admin.token, 'DELETE', `/guilds/${g.id}`, { password: 'password1', name: g.name })
await finish()
