// Instance admins observing a server read-only without joining it (backend routes/admin_observe.rs): they read every
// channel (private ones too) and receive its live events, but are never a member, can't act, leave nothing members can
// see, and every session and channel read is in the admin access log.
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

const admin = await adminToken()
const owner = await reg('obsowner'), member = await reg('obsmember'), outsider = await reg('obsoutsider')
const g = await call(owner.token, 'POST', '/guilds', { name: `Observe ${S}` })
const general = g.channels.find((x) => x.kind === 'text')
await call(member.token, 'POST', `/invites/${(await call(owner.token, 'POST', `/guilds/${g.id}/invites`, {})).code}`)
const secret = await call(owner.token, 'POST', `/guilds/${g.id}/channels`, { name: 'staff-only' })
await call(owner.token, 'PUT', `/channels/${secret.id}/permissions/${g.id}`, { kind: 'role', allow: 0, deny: 1024 })
const old = await call(owner.token, 'POST', `/channels/${secret.id}/messages`, { content: `before ${S}` })
const memberIds = async () => (await call(owner.token, 'GET', `/guilds/${g.id}/members`)).map((m) => m.user_id).sort()
const membersBefore = await memberIds()
const ownerWs = await live(owner.token)

console.log('-- who may')
ok('not a member, the admin sees nothing before', (await raw(admin.token, 'GET', `/guilds/${g.id}`)).status === 404 && (await raw(admin.token, 'GET', `/channels/${secret.id}/messages`)).status === 404)
ok('people who are not instance admins cannot observe', (await raw(outsider.token, 'POST', `/admin/guilds/${g.id}/observe`, {})).status === 403)
ok('nor can the server owner, who is not one', (await raw(owner.token, 'POST', `/admin/guilds/${g.id}/observe`, {})).status === 403)

console.log('-- observing')
const adminWs = await live(admin.token)
const snap = await call(admin.token, 'POST', `/admin/guilds/${g.id}/observe`, { note: 'e2e look' })
ok('starting returns the server with every channel, the private one included', snap.guild?.id === g.id && snap.channels.some((c) => c.id === secret.id) && !!snap.expires_at)
ok('the admin socket hears it started', await until(() => adminWs.events.some((e) => e.t === 'OBSERVE_START' && e.d.guild_id === g.id)))
ok('GET /guilds/:id and its channel list work', (await raw(admin.token, 'GET', `/guilds/${g.id}`)).status === 200 && (await call(admin.token, 'GET', `/guilds/${g.id}/channels`)).some((c) => c.id === secret.id))
ok('history of a private channel reads', (await call(admin.token, 'GET', `/channels/${secret.id}/messages`)).some((m) => m.id === old.id))
ok('roles and the member list read', Array.isArray(await call(admin.token, 'GET', `/guilds/${g.id}/roles`)) && (await call(admin.token, 'GET', `/guilds/${g.id}/members`)).length === membersBefore.length)
const fresh = await call(owner.token, 'POST', `/channels/${secret.id}/messages`, { content: `live ${S}` })
ok('new messages in private channels arrive live', await until(() => adminWs.events.some((e) => e.t === 'MESSAGE_CREATE' && e.d.message.id === fresh.id)))
ok('a second session start extends instead of stacking', (await call(admin.token, 'POST', `/admin/guilds/${g.id}/observe`, {})).guild_id === g.id && sql(`SELECT count(*) FROM admin_observations WHERE guild_id = '${g.id}' AND ended_at IS NULL`) === '1')

console.log('-- read-only')
ok('cannot post', [403, 404].includes((await raw(admin.token, 'POST', `/channels/${general.id}/messages`, { content: 'hi' })).status))
ok('cannot react', [403, 404].includes((await raw(admin.token, 'PUT', `/channels/${general.id}/messages/${fresh.id}/reactions/%F0%9F%91%8D`)).status))
ok('cannot type or mark read (no typing dots, no receipts)', [403, 404].includes((await raw(admin.token, 'POST', `/channels/${secret.id}/typing`)).status) && [403, 404].includes((await raw(admin.token, 'PUT', `/channels/${secret.id}/read`, { message_id: fresh.id })).status))
ok('cannot invite or change the server', [403, 404].includes((await raw(admin.token, 'POST', `/guilds/${g.id}/invites`, {})).status) && [403, 404].includes((await raw(admin.token, 'PATCH', `/guilds/${g.id}`, { name: 'x' })).status))

console.log('-- invisible to the server')
ok('not in the member list', JSON.stringify(await memberIds()) === JSON.stringify(membersBefore) && !(await memberIds()).includes(admin.user.id))
// (READY and presence carry the instance-wide online list, which has always included the admin like anyone else.)
ok('no event to members names the admin', !JSON.stringify(ownerWs.events.filter((e) => e.t !== 'READY' && e.t !== 'PRESENCE_UPDATE')).includes(admin.user.id))
ok('nothing in the server audit log', !JSON.stringify(await call(owner.token, 'GET', `/guilds/${g.id}/audit`)).includes(admin.user.id))
ok('no membership row at all', sql(`SELECT count(*) FROM guild_members WHERE guild_id = '${g.id}' AND user_id = '${admin.user.id}'`) === '0')

console.log('-- logged')
const actions = sql(`SELECT string_agg(action, ',' ORDER BY at) FROM admin_access_log WHERE actor_id = '${admin.user.id}' AND ('${g.id}' = ANY(target_ids) OR '${secret.id}' = ANY(target_ids))`)
ok('start, extension and channel reads are in the access log', /server\.observe\.start/.test(actions) && /server\.observe\.read/.test(actions) && /server\.observe\.extend/.test(actions), actions)
ok('with the note', sql(`SELECT justification FROM admin_access_log WHERE actor_id = '${admin.user.id}' AND action = 'server.observe.start' AND '${g.id}' = ANY(target_ids)`) === 'e2e look')

console.log('-- UI')
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await p.goto(`${WEB}/login`); await p.evaluate((t) => localStorage.setItem('parley.token', t), admin.token)
await p.goto(`${WEB}/channels/${g.id}/${secret.id}`)
ok('a reload picks the session back up, on the private channel', await p.waitForSelector('[data-observer-bar]', { timeout: 15000 }).then(() => true).catch(() => false))
ok('its messages show and there is no message box', await p.getByText(`live ${S}`).count() > 0 && await p.locator('[data-observer-bar]').count() === 1 && await p.locator('[data-composer-box]').count() === 0)
ok('the server icon carries the eye', await p.locator(`[data-guild-icon="${g.id}"] [data-guild-observing]`).count() === 1)
await p.screenshot({ path: 'observe-bar.png' })
await p.click('[data-observe-stop]')
ok('Stop returns to the console and drops the server', await until(async () => p.url().includes(`/admin/servers/${g.id}`)) && await until(async () => (await p.locator(`[data-guild-icon="${g.id}"]`).count()) === 0))
ok('the session ended in the database', sql(`SELECT count(*) FROM admin_observations WHERE guild_id = '${g.id}' AND ended_at IS NULL`) === '0')
ok('and reads are refused again', (await raw(admin.token, 'GET', `/channels/${secret.id}/messages`)).status === 404)
await p.click(`[data-admin-observe="${g.id}"]`)
ok('Observe in the admin console opens the server', await p.waitForSelector('[data-observer-bar]', { timeout: 15000 }).then(() => true).catch(() => false) && p.url().includes(`/channels/${g.id}`))
await browser.close()

console.log('-- expiry')
sql(`UPDATE admin_observations SET expires_at = now() - interval '1 second' WHERE guild_id = '${g.id}' AND ended_at IS NULL`)
ok('a session past its end reads nothing', (await raw(admin.token, 'GET', `/channels/${secret.id}/messages`)).status === 404)
const after = await call(owner.token, 'POST', `/channels/${secret.id}/messages`, { content: `after ${S}` })
await sleep(800)
ok('and hears nothing new', !adminWs.events.some((e) => e.t === 'MESSAGE_CREATE' && e.d.message.id === after.id))

adminWs.ws?.close(); ownerWs.ws?.close()
await call(owner.token, 'DELETE', `/guilds/${g.id}`, { password: 'password1', name: g.name })
await finish()
