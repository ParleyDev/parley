// Raise hand in voice channels and calls (Teams-style): the call bar's button and shortcut, a numbered badge on each
// raised hand's tile for everyone, a notice, the header's list in order, lowering your own, moderators (Mute Members)
// lowering anyone's or all, others refused, the hand coming down after you speak and when you leave, stages keeping
// their own audience hand, and DM calls.
import { chromium } from 'playwright'
import { WEB, S, reg, call, raw, ok, finish, openDms } from '../lib.mjs'

const a = await reg('hosta'), b = await reg('handb'), c = await reg('handc')
const g = await call(a.token, 'POST', '/guilds', { name: `Hands ${S}` })
const inv = await call(a.token, 'POST', `/guilds/${g.id}/invites`, {})
for (const u of [b, c]) await call(u.token, 'POST', `/invites/${inv.code}`)
const vc = g.channels.find((x) => x.kind === 'voice')
await call(a.token, 'PATCH', `/channels/${vc.id}`, { e2ee: false }).catch(() => {})
const stage = await call(a.token, 'POST', `/guilds/${g.id}/channels`, { name: 'Talks', kind: 'stage' })

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }); const errors = []
const page = async (tok) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['microphone'] })
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(`${WEB}/login`); await p.evaluate((t) => localStorage.setItem('parley.token', t), tok)
  return p
}
const join = async (p, ch = vc.id) => { await p.goto(`${WEB}/channels/${g.id}/${ch}`); await p.waitForSelector('text=Join Voice'); await p.click('text=Join Voice'); await p.waitForSelector('[data-voice-leave]') }
const toggleMic = (p) => p.click('[data-call-mic]')
const badge = (p, uid) => p.locator(`[data-voice-tile="${uid}"] [data-hand-badge]`).first()
const until = async (f, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)) } return !!(await f()) }

const pa = await page(a.token), pb = await page(b.token), pc = await page(c.token)
for (const p of [pa, pb, pc]) await join(p)
await pa.waitForFunction(() => document.querySelectorAll('[data-voice-tile]').length === 3, null, { timeout: 15000 })
// b and c keep their microphones off for now: speaking lowers a raised hand (checked below).
await toggleMic(pb); await toggleMic(pc)

console.log('-- raising')
ok('the call bar has Raise Hand', await pb.locator('[data-call-hand="down"]').count() === 1)
await pb.click('[data-call-hand]')
ok('a raised hand shows on its tile for everyone, numbered', await until(async () => (await badge(pa, b.user.id).count()) === 1 && (await badge(pa, b.user.id).getAttribute('data-hand-badge')) === '1'))
ok('the button turns into Lower Hand', await pb.locator('[data-call-hand="up"]').count() === 1)
ok('the others get a notice', await until(async () => (await pa.locator('[data-toast]', { hasText: 'raised their hand' }).count()) >= 1))
ok('the tile has a yellow border', /border-warn/.test(await pa.locator(`[data-voice-tile="${b.user.id}"]`).first().getAttribute('class')))
await pc.keyboard.press('Control+Shift+K')
ok('the shortcut raises it too, second in line', await until(async () => (await badge(pa, c.user.id).getAttribute('data-hand-badge').catch(() => null)) === '2'))
ok('the sidebar shows the hands', await until(async () => (await pa.locator('[data-voice-hand]').count()) === 2))
ok('the header counts them', (await pa.locator('[data-raised-hands]').getAttribute('data-raised-hands')) === '2')
await pc.click('[data-raised-hands]')
ok('its list is in the order raised', (await pc.locator('[data-raised-hand]').evaluateAll((els) => els.map((e) => e.getAttribute('data-raised-hand')))).join() === [b.user.id, c.user.id].join())
ok('without Mute Members, only your own has Lower', await pc.locator(`[data-lower-hand="${b.user.id}"]`).count() === 0 && await pc.locator(`[data-lower-hand="${c.user.id}"]`).count() === 1 && await pc.locator('[data-lower-all-hands]').count() === 0)
await pc.keyboard.press('Escape'); await pc.mouse.click(5, 5)
ok("and lowering someone else's is refused", (await raw(c.token, 'DELETE', `/channels/${vc.id}/voice/hands/${b.user.id}`)).status === 403)
ok('as is lowering everyone\'s', (await raw(c.token, 'DELETE', `/channels/${vc.id}/voice/hands`)).status === 403)

console.log('-- lowering')
await pb.click('[data-call-hand]')
ok('Lower Hand puts yours down, and the next moves up', await until(async () => (await badge(pa, b.user.id).count()) === 0 && (await badge(pa, c.user.id).getAttribute('data-hand-badge').catch(() => null)) === '1'))
await pa.click(`[data-voice-tile="${c.user.id}"]`, { button: 'right' }); await pa.waitForSelector('[data-context-menu]')
await pa.locator('[data-context-menu] [data-menu-item^="Lower Hand"], [data-context-menu] button:has-text("Lower Hand")').first().click()
ok('a moderator lowers it from the tile menu', await until(async () => (await badge(pc, c.user.id).count()) === 0 && (await pc.locator('[data-call-hand="down"]').count()) === 1))
await pb.click('[data-call-hand]'); await pc.click('[data-call-hand]')
await until(async () => (await pa.locator('[data-raised-hands]').getAttribute('data-raised-hands').catch(() => null)) === '2')
await pa.click('[data-raised-hands]'); await pa.click('[data-lower-all-hands]')
ok('Lower all hands', await until(async () => (await pa.locator('[data-raised-hands]').count()) === 0 && (await pb.locator('[data-call-hand="down"]').count()) === 1 && (await pc.locator('[data-call-hand="down"]').count()) === 1))
ok('nothing to lower: not found', (await raw(a.token, 'DELETE', `/channels/${vc.id}/voice/hands/${b.user.id}`)).status === 404)

console.log('-- it comes down by itself')
await pc.click('[data-call-hand]')
await until(async () => (await badge(pa, c.user.id).count()) === 1)
await pc.click('[data-voice-leave]'); await join(pc)
ok('leaving the call lowers it', await until(async () => (await pc.locator('[data-call-hand="down"]').count()) === 1 && (await badge(pa, c.user.id).count()) === 0))
// b speaks: the fake microphone plays a tone once it is unmuted.
await pb.click('[data-call-hand]')
await until(async () => (await badge(pa, b.user.id).count()) === 1)
await toggleMic(pb)  // back on
ok('speaking for a couple of seconds lowers it, and says so', await until(async () => (await pb.locator('[data-call-hand="down"]').count()) === 1 && (await pb.locator('[data-toast]', { hasText: 'lowered because you spoke' }).count()) === 1, 12000))

console.log('-- stages')
await join(pb, stage.id)
ok('a stage keeps its own audience hand', await pb.locator('[data-call-hand]').count() === 0 && await pb.locator('[data-voice-controls] button[aria-label="Raise Hand"]').count() === 1)
ok('no page errors', errors.length === 0, errors.join(' | '))
for (const p of [pa, pb, pc]) await p.click('[data-voice-leave]').catch(() => {})

console.log('-- DM calls')
await openDms(b, c)
const dm = await call(b.token, 'POST', '/users/@me/channels', { recipient_id: c.user.id })
await pb.goto(`${WEB}/channels/@me/${dm.id}`); await pb.click('[data-start-call]'); await pb.waitForSelector('[data-dm-call]')
await pc.goto(`${WEB}/channels/@me/${dm.id}`); await pc.waitForSelector('[data-dm-call]')
await pc.waitForSelector('[data-join-call]', { timeout: 10000 }); await pc.click('[data-join-call]')
await pc.waitForSelector('[data-dm-controls] [data-call-hand]', { timeout: 15000 }).catch(() => {})
await pc.click('[data-dm-controls] [data-call-hand]')
ok('a DM call has hands too', await until(async () => (await pb.locator(`[data-call-participant="${c.user.id}"] [data-hand-badge="1"]`).count()) === 1 && (await pb.locator('[data-raised-hands="1"]').count()) === 1))
ok('nobody else can lower one in a 1:1 call', (await raw(b.token, 'DELETE', `/channels/${dm.id}/voice/hands/${c.user.id}`)).status === 403)

ok('no page errors', errors.length === 0, errors.join(' | '))
await call(a.token, 'DELETE', `/guilds/${g.id}`, { password: 'password1', name: g.name })
await browser.close(); await finish()
