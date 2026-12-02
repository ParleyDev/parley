// Alerts only for what you should get. Mutes count from anywhere above a place (a thread's channel, its category, the
// server) and "Nothing" silences it too, for pushes, rings, voice invites, event notices and the app icon's number;
// people you block or ignore don't alert you; message requests wait quietly; an event's start isn't sent to people
// who left the server or can't see its channel. (Who receives a private channel's messages at all: privateaudience.)
import http from 'node:http'
import { generateKeyPairSync } from 'node:crypto'
import { B, S, reg, call, callS, ok, finish, adminToken, makeAdult } from '../lib.mjs'

const HOST = process.env.PARLEY_EMBED_HOST ?? '172.30.0.1'
const sent = [], apns = []
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c }); req.on('end', () => {
    if (req.url === '/token') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ access_token: 'stub', expires_in: 3600 })); return }
    if (req.url.startsWith('/3/device/')) { apns.push({ token: req.url.slice(10), body: JSON.parse(body) }); res.writeHead(200); res.end(); return }
    if (req.url.endsWith('/messages:send')) { sent.push(JSON.parse(body).message); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"name":"x"}'); return }
    res.writeHead(404); res.end()
  })
})
await new Promise((r) => server.listen(0, '0.0.0.0', r))
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const sa = JSON.stringify({ type: 'service_account', project_id: 'test', client_email: `alerts-${S}@test.iam.gserviceaccount.com`, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })
const admin = await adminToken()
let settings = await call(admin.token, 'GET', '/admin/settings')
const put = async (patch) => { const r = await callS(admin.token, 'PUT', '/admin/settings', { ...settings, ...patch }); if (r.status === 200) settings = r.body; return r }
const p8 = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' })
await put({ fcm_service_account: sa, fcm_endpoint: `http://${HOST}:${server.address().port}`, apns_key: p8, apns_key_id: 'ABC123DEFG', apns_team_id: '45H7F9K932', apns_endpoint: `http://${HOST}:${server.address().port}` })

const WS = B.replace(/^http/, 'ws').replace(/\/api$/, '') + '/ws'
const live = (token) => new Promise((resolve) => {
  const ws = new WebSocket(`${WS}?token=${token}`); const events = []
  ws.onmessage = (e) => { const ev = JSON.parse(e.data); events.push(ev); if (ev.t === 'READY') resolve({ ws, events }) }
  ws.onerror = () => resolve({ ws: null, events }); ws.onclose = () => resolve({ ws: null, events })
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(120) } return !!(await f()) }

const a = await reg('alerter'), b = await reg('listener'), c = await reg('stranger')
const token = `alerts-${S}-${'t'.repeat(40)}`
await call(b.token, 'PUT', '/users/@me/push-tokens', { platform: 'android', token })
const pushes = () => sent.filter((m) => m.token === token)
// Mention b from a, and wait to see whether b's phone hears of it.
const pushed = async (cid, words) => {
  const before = pushes().length
  await call(a.token, 'POST', `/channels/${cid}/messages`, { content: `<@${b.user.id}> ${words} ${S}` })
  await until(() => pushes().length > before, 2500)
  return pushes().length > before
}
const notif = (target, body) => call(b.token, 'PUT', `/users/@me/notification-settings/${target}`, body)

const g = await call(a.token, 'POST', '/guilds', { name: `Alerts ${S}` })
const inv = await call(a.token, 'POST', `/guilds/${g.id}/invites`, {})
for (const u of [b, c]) await call(u.token, 'POST', `/invites/${inv.code}`)
const cat = await call(a.token, 'POST', `/guilds/${g.id}/channels`, { name: 'Topics', kind: 'category' })
const tc = await call(a.token, 'POST', `/guilds/${g.id}/channels`, { name: 'chat', kind: 'text', parent_id: cat.id })
const root = await call(a.token, 'POST', `/channels/${tc.id}/messages`, { content: 'root' })
const thread = await call(a.token, 'POST', `/channels/${tc.id}/threads`, { name: 'Side talk', message_id: root.id })
await call(b.token, 'POST', `/channels/${thread.id}/messages`, { content: 'joining in' })

console.log('-- push: mutes count from everything above')
ok('a mention in a thread pushes (b is offline)', await pushed(thread.id, 'baseline'))
await notif(cat.id, { mute_minutes: 0 })
ok('muting the category silences its channel', !(await pushed(tc.id, 'in a muted category')))
ok('...and threads inside it', !(await pushed(thread.id, 'thread in a muted category')))
await notif(cat.id, { unmute: true, level: 'nothing' })
ok('a category set to Nothing silences its threads too', !(await pushed(thread.id, 'category on nothing')))
await notif(tc.id, { level: 'all' })
ok("the channel's own setting still wins over its category's", await pushed(thread.id, 'channel says all'))
await notif(tc.id, { level: 'default' }); await notif(cat.id, { level: 'default' })
await notif(g.id, { mute_minutes: 15 })
ok('muting the server silences it all', !(await pushed(thread.id, 'server muted')))
await notif(g.id, { unmute: true })
await call(b.token, 'PUT', `/users/@me/notification-settings/${cat.id}`, { mobile_push: false })
ok('mobile push off on the category reaches its threads', !(await pushed(thread.id, 'push off above')))
await call(b.token, 'PUT', `/users/@me/notification-settings/${cat.id}`, { mobile_push: true })
ok('and back on, it pushes again', await pushed(thread.id, 'push on'))

console.log('-- push: people you block, and message requests')
await call(b.token, 'PUT', `/users/@me/relationships/${a.user.id}/block`)
ok("someone you blocked doesn't push", !(await pushed(tc.id, 'blocked')))
await call(b.token, 'DELETE', `/users/@me/relationships/${a.user.id}`)
ok('unblocked, they do again', await pushed(tc.id, 'unblocked'))
const req = await call(c.token, 'POST', '/users/@me/channels', { recipient_id: b.user.id })
const before = pushes().length
await call(c.token, 'POST', `/channels/${req.id}/messages`, { content: `hello stranger ${S}` }); await sleep(2000)
ok("a message request doesn't push", pushes().length === before)

console.log('-- the app icon number leaves muted places out')
// The number rides on each iOS push (aps.badge): unread mentions in places b hasn't muted.
const ios = `ios-${token}`
await call(b.token, 'PUT', '/users/@me/push-tokens', { platform: 'ios', token: ios })
const quiet = await call(a.token, 'POST', `/guilds/${g.id}/channels`, { name: 'quiet', kind: 'text' })
await notif(quiet.id, { mute_minutes: 0 })
for (const cid of [g.channels.find((x) => x.kind === 'text').id, tc.id, thread.id]) { const m = await call(a.token, 'GET', `/channels/${cid}/messages?limit=1`); if (m?.[0]) await call(b.token, 'PUT', `/channels/${cid}/read`, { message_id: m[0].id }) }
for (let i = 0; i < 3; i++) await call(a.token, 'POST', `/channels/${quiet.id}/messages`, { content: `<@${b.user.id}> muted ${i}` })
const n0 = apns.length
await call(a.token, 'POST', `/channels/${tc.id}/messages`, { content: `<@${b.user.id}> counted ${S}` })
await until(() => apns.length > n0)
const last = apns.filter((x) => x.token === ios).at(-1)
// 1 mention here + 1 message request (from the stranger); the 3 mentions in the muted channel don't count.
ok("the icon's number leaves out mentions in a muted channel", last?.body?.aps?.badge === 2, JSON.stringify(last?.body?.aps))

console.log('-- rings and voice invites')
const sb = await live(b.token)
await makeAdult(a, b)
await call(a.token, 'POST', '/users/@me/relationships', { user_id: b.user.id }); await call(b.token, 'PUT', `/users/@me/relationships/${a.user.id}`)
const dm = await call(a.token, 'POST', '/users/@me/channels', { recipient_id: b.user.id })
const sa2 = await live(a.token)
sa2.ws.send(JSON.stringify({ op: 'voice_join', channel_id: dm.id, e2ee: true })); await sleep(600)
const rings = () => sb.events.filter((e) => e.t === 'CALL_RING' && e.d.channel_id === dm.id).length
await notif(dm.id, { mute_minutes: 0 })
let r = await callS(a.token, 'POST', `/channels/${dm.id}/call/ring`, { user_ids: [b.user.id] })
await sleep(700)
ok("a muted DM doesn't ring, and the caller isn't told", r.status === 204 && rings() === 0, String(r.status))
await notif(dm.id, { unmute: true })
await callS(a.token, 'POST', `/channels/${dm.id}/call/ring`, { user_ids: [b.user.id] })
ok('unmuted, it rings', await until(() => rings() === 1))
sa2.ws.send(JSON.stringify({ op: 'voice_leave' })); await sleep(400)

const vc = g.channels.find((x) => x.kind === 'voice')
sa2.ws.send(JSON.stringify({ op: 'voice_join', channel_id: vc.id, e2ee: true })); await sleep(600)
const invites = () => sb.events.filter((e) => e.t === 'VOICE_INVITE').length
await notif(g.id, { mute_minutes: 0 })
r = await callS(a.token, 'POST', `/channels/${vc.id}/voice-invite`, { user_id: b.user.id }); await sleep(700)
ok("a voice invite into a muted server doesn't alert, and the inviter isn't told", r.status === 204 && invites() === 0, String(r.status))
await notif(g.id, { unmute: true }); await sleep(31000)   // the invite cooldown
r = await callS(a.token, 'POST', `/channels/${vc.id}/voice-invite`, { user_id: b.user.id })
ok('unmuted, it does', await until(() => invites() === 1), String(r.status))
sa2.ws.send(JSON.stringify({ op: 'voice_leave' }))

console.log('-- an event starting')
const sc = await live(c.token)
const at = (h) => new Date(Date.now() + h * 3600e3).toISOString()
const secret = await call(a.token, 'POST', `/guilds/${g.id}/channels`, { name: 'Backstage', kind: 'voice' })
await call(a.token, 'PUT', `/channels/${secret.id}/permissions/${g.id}`, { kind: 'role', allow: 0, deny: 1024 })
const ev1 = await call(a.token, 'POST', `/guilds/${g.id}/events`, { name: `Hidden ${S}`, starts_at: at(1), channel_id: secret.id })
const ev2 = await call(a.token, 'POST', `/guilds/${g.id}/events`, { name: `Open ${S}`, starts_at: at(1), location: 'the park' })
for (const e of [ev1, ev2]) for (const u of [b, c]) await call(u.token, 'PUT', `/guilds/${g.id}/events/${e.id}/rsvp`)
const starts = (s, id) => s.events.filter((e) => e.t === 'EVENT_START' && e.d.id === id).length
await call(a.token, 'POST', `/guilds/${g.id}/events/${ev1.id}/start`); await sleep(800)
ok("an event in a channel you can't see doesn't tell you it started", starts(sb, ev1.id) === 0 && starts(sc, ev1.id) === 0)
await notif(g.id, { mute_minutes: 0 })
await call(c.token, 'DELETE', `/guilds/${g.id}/members/@me`)
await call(a.token, 'POST', `/guilds/${g.id}/events/${ev2.id}/start`); await sleep(800)
ok("nor if you muted the server, or left it", starts(sb, ev2.id) === 0 && starts(sc, ev2.id) === 0)

for (const s of [sb, sa2, sc]) s.ws?.close()
await put({ fcm_service_account: '', fcm_endpoint: '', apns_key: '', apns_key_id: '', apns_team_id: '', apns_endpoint: '' })
await call(a.token, 'DELETE', `/guilds/${g.id}`, { password: 'password1', name: g.name })
server.close(); await finish()
