// Instance admins observing a DM or group chat read-only without joining it (backend routes/admin_observe.rs): they read
// its history and receive its live messages, but are never a member, can't act, leave nothing the people in it can see,
// and every session and read is in the admin access log.
import { execSync } from 'node:child_process'
import { B, WEB, S, reg, call, raw, ok, finish, adminToken, testContainer, launchBrowser } from '../lib.mjs'

const sql = (q) => execSync(`docker exec ${testContainer('db')} psql -U parley -tAc "${q.replace(/"/g, '\\"')}"`, { stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim()
const WS = B.replace(/^http/, 'ws').replace(/\/api$/, '') + '/ws'
const live = (token) => new Promise((resolve) => {
  const ws = new WebSocket(`${WS}?token=${token}`); const events = []
  ws.onmessage = (e) => { const ev = JSON.parse(e.data); events.push(ev); if (ev.t === 'READY') resolve({ ws, events }) }
  ws.onerror = () => resolve({ ws: null, events })
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(120) } return !!(await f()) }
const befriend = async (x, y) => { await call(x.token, 'POST', '/users/@me/relationships', { user_id: y.user.id }); await call(y.token, 'PUT', `/users/@me/relationships/${x.user.id}`) }

const admin = await adminToken()
const a = await reg('odmA'), b = await reg('odmB'), c = await reg('odmC'), outsider = await reg('odmOut')
await befriend(a, b); await befriend(a, c)
const dm = await call(a.token, 'POST', '/users/@me/channels', { recipient_id: b.user.id })
const group = await call(a.token, 'POST', '/users/@me/channels', { recipient_ids: [b.user.id, c.user.id], name: `Trio ${S}` })
const old = await call(a.token, 'POST', `/channels/${dm.id}/messages`, { content: `before ${S}` })
const g = await call(a.token, 'POST', '/guilds', { name: `ODM ${S}` })
const membersOf = (cid) => sql(`SELECT string_agg(user_id::text, ',' ORDER BY user_id) FROM channel_members WHERE channel_id = '${cid}'`)
const dmMembers = membersOf(dm.id), groupMembers = membersOf(group.id)
const aWs = await live(a.token), bWs = await live(b.token)

console.log('-- who may')
ok('not in it, the admin reads nothing before', (await raw(admin.token, 'GET', `/channels/${dm.id}/messages`)).status === 404)
ok('people who are not instance admins cannot observe', (await raw(outsider.token, 'POST', `/admin/channels/${dm.id}/observe`, {})).status === 403 && (await raw(a.token, 'POST', `/admin/channels/${group.id}/observe`, {})).status === 403)
ok('a server channel goes by its server', (await raw(admin.token, 'POST', `/admin/channels/${g.channels[0].id}/observe`, {})).status === 400)

console.log('-- observing a DM')
const adminWs = await live(admin.token)
const snap = await call(admin.token, 'POST', `/admin/channels/${dm.id}/observe`, { note: 'e2e dm look' })
ok('starting returns the conversation with both people as recipients', snap.channel?.id === dm.id && snap.channel.recipients.map((u) => u.id).sort().join() === [a.user.id, b.user.id].sort().join() && !!snap.expires_at)
ok('the admin socket hears it started', await until(() => adminWs.events.some((e) => e.t === 'OBSERVE_START' && e.d.channel_id === dm.id)))
ok('history reads', (await call(admin.token, 'GET', `/channels/${dm.id}/messages`)).some((m) => m.id === old.id))
const fresh = await call(b.token, 'POST', `/channels/${dm.id}/messages`, { content: `live ${S}` })
ok('new messages arrive live', await until(() => adminWs.events.some((e) => e.t === 'MESSAGE_CREATE' && e.d.message.id === fresh.id)))
ok('a second start extends instead of stacking', (await call(admin.token, 'POST', `/admin/channels/${dm.id}/observe`, {})).channel_id === dm.id && sql(`SELECT count(*) FROM admin_observations WHERE channel_id = '${dm.id}' AND ended_at IS NULL`) === '1')
ok('it is listed among the running sessions', (await call(admin.token, 'GET', '/admin/observations')).some((o) => o.channel_id === dm.id))

console.log('-- read-only')
ok('cannot post', [403, 404].includes((await raw(admin.token, 'POST', `/channels/${dm.id}/messages`, { content: 'hi' })).status))
ok('cannot react', [403, 404].includes((await raw(admin.token, 'PUT', `/channels/${dm.id}/messages/${fresh.id}/reactions/%F0%9F%91%8D`)).status))
ok('cannot type or mark read (no typing dots, no receipts)', [403, 404].includes((await raw(admin.token, 'POST', `/channels/${dm.id}/typing`)).status) && [403, 404].includes((await raw(admin.token, 'PUT', `/channels/${dm.id}/read`, { message_id: fresh.id })).status))
ok('cannot call', [403, 404].includes((await raw(admin.token, 'POST', `/channels/${dm.id}/call/ring`, { user_ids: [b.user.id] })).status))

console.log('-- group chats')
await call(admin.token, 'POST', `/admin/channels/${group.id}/observe`, {})
const gm = await call(c.token, 'POST', `/channels/${group.id}/messages`, { content: `group live ${S}` })
ok('a group chat reads and arrives live too', (await call(admin.token, 'GET', `/channels/${group.id}/messages`)).some((m) => m.id === gm.id) && await until(() => adminWs.events.some((e) => e.t === 'MESSAGE_CREATE' && e.d.message.id === gm.id)))
await call(a.token, 'PATCH', `/channels/${group.id}`, { name: `Renamed ${S}` })
ok('a rename reaches the observer', await until(() => adminWs.events.some((e) => e.t === 'CHANNEL_UPDATE' && e.d.id === group.id && e.d.name === `Renamed ${S}`)))
ok('cannot leave or add people', [403, 404].includes((await raw(admin.token, 'DELETE', `/channels/${group.id}/recipients/${admin.user.id}`)).status) && [400, 403, 404].includes((await raw(admin.token, 'PUT', `/channels/${group.id}/recipients/${outsider.user.id}`)).status))

console.log('-- invisible to the people in it')
ok('membership is untouched', membersOf(dm.id) === dmMembers && membersOf(group.id) === groupMembers)
ok('their own view lists nobody new', (await call(a.token, 'GET', '/users/@me/channels')).filter((d) => d.id === dm.id || d.id === group.id).every((d) => !d.recipients.some((u) => u.id === admin.user.id)))
ok('no event to them names the admin', ![aWs, bWs].some((w) => JSON.stringify(w.events.filter((e) => e.t !== 'READY' && e.t !== 'PRESENCE_UPDATE')).includes(admin.user.id)))

console.log('-- logged')
const actions = sql(`SELECT string_agg(action, ',' ORDER BY at) FROM admin_access_log WHERE actor_id = '${admin.user.id}' AND '${dm.id}' = ANY(target_ids)`)
ok('start, extension and reads are in the access log', /conversation\.observe\.start/.test(actions) && /conversation\.observe\.extend/.test(actions) && /conversation\.observe\.read/.test(actions), actions)
ok('with the note', sql(`SELECT justification FROM admin_access_log WHERE actor_id = '${admin.user.id}' AND action = 'conversation.observe.start' AND '${dm.id}' = ANY(target_ids)`) === 'e2e dm look')

console.log('-- UI')
await call(admin.token, 'DELETE', `/admin/channels/${dm.id}/observe`)
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await p.goto(`${WEB}/login`); await p.evaluate((t) => localStorage.setItem('parley.token', t), admin.token)
await p.goto(`${WEB}/admin/users/${b.user.id}/content`)
await p.click('[data-admin-content-tab="places"]')
await p.click(`[data-admin-observe-dm="${dm.id}"]`)
ok('Observe in the admin console opens the DM', await p.waitForSelector('[data-observer-bar]', { timeout: 15000 }).then(() => true).catch(() => false) && p.url().includes(`/channels/@me/${dm.id}`))
ok('its messages show, with no message box and no call buttons', await p.getByText(`live ${S}`).count() > 0 && await p.locator('[data-composer-box]').count() === 0 && await p.locator('[data-start-call]').count() === 0)
ok('the header names both people', (await p.locator('[data-observed-header]').innerText()).includes('&'))
ok('the DM list shows it with the eye', await p.locator(`[data-observed-row="${dm.id}"]`).count() === 1)
await p.screenshot({ path: 'observe-dm.png' })
await p.reload()
ok('a reload picks the session back up', await p.waitForSelector('[data-observer-bar]', { timeout: 15000 }).then(() => true).catch(() => false) && p.url().includes(dm.id))
await p.click('[data-observe-stop]')
ok('Stop leaves it and drops it from the list', await until(async () => !p.url().includes(dm.id)) && await until(async () => (await p.locator(`[data-observed-row="${dm.id}"]`).count()) === 0))
ok('and reads are refused again', (await raw(admin.token, 'GET', `/channels/${dm.id}/messages`)).status === 404)
await browser.close()

console.log('-- expiry')
sql(`UPDATE admin_observations SET expires_at = now() - interval '1 second' WHERE channel_id = '${group.id}' AND ended_at IS NULL`)
ok('a session past its end reads nothing', (await raw(admin.token, 'GET', `/channels/${group.id}/messages`)).status === 404)
const after = await call(c.token, 'POST', `/channels/${group.id}/messages`, { content: `after ${S}` })
await sleep(800)
ok('and hears nothing new', !adminWs.events.some((e) => e.t === 'MESSAGE_CREATE' && e.d.message.id === after.id))

adminWs.ws?.close(); aWs.ws?.close(); bWs.ws?.close()
await finish()
