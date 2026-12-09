import { chromium } from 'playwright'
import { WEB, reg, call, ok, finish } from '../lib.mjs'
// The hover toolbar (quick reactions, Add Reaction, Reply, Edit, More) sits above the hovered message, over the gap
// and the message before, never on the message's own text; for the top message on screen it drops inside.
const a = await reg('alice'), b = await reg('bob')
const g = await call(a.token, 'POST', '/guilds', { name: 'Tools Land' }); const inv = await call(a.token, 'POST', `/guilds/${g.id}/invites`, {}); await call(b.token, 'POST', `/invites/${inv.code}`)
const tc = g.channels.find((x) => x.kind === 'text').id
const ms = []
for (let i = 0; i < 30; i++) ms.push(await call(b.token, 'POST', `/channels/${tc}/messages`, { content: `line ${i} I made a ton of changes to the DAW, I don't know if you had a look since` }))
const browser = await chromium.launch(); const errors = []
const p = await browser.newPage({ viewport: { width: 900, height: 700 } }); p.on('pageerror', (e) => errors.push(e.message))
await p.goto(`${WEB}/login`); await p.evaluate((t) => localStorage.setItem('parley.token', t), a.token)
await p.goto(`${WEB}/channels/${g.id}/${tc}`); await p.waitForTimeout(1500)

const tools = (id) => p.locator(`[data-msg-id="${id}"] [data-msg-tools]`)
const last = ms.at(-1).id
await p.hover(`[data-msg-id="${last}"] .msg-content`); await p.waitForTimeout(200)
{
  const tb = await tools(last).boundingBox(), text = await p.locator(`[data-msg-id="${last}"] .msg-content`).boundingBox()
  ok('the toolbar shows above a message in the middle of the list', (await tools(last).getAttribute('data-msg-tools')) === 'above')
  ok('it does not cover the message text', tb && text && tb.y + tb.height <= text.y + 2, JSON.stringify({ tb, text }))
}
await p.screenshot({ path: 'msgtools-above.png', clip: { x: 300, y: 450, width: 600, height: 250 } })

// The top message on screen: no room above it.
const top = await p.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-msg-id]')]
  let box = rows[0]?.parentElement; while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  const t = box.getBoundingClientRect().top
  return rows.find((r) => r.getBoundingClientRect().top >= t - 1)?.getAttribute('data-msg-id')
})
await p.mouse.move(0, 0); await p.locator(`[data-msg-id="${top}"]`).scrollIntoViewIfNeeded()
await p.evaluate((id) => { const r = document.querySelector(`[data-msg-id="${id}"]`); let box = r.parentElement; while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement; box.scrollTop += r.getBoundingClientRect().top - box.getBoundingClientRect().top }, top)
await p.waitForTimeout(200)
await p.hover(`[data-msg-id="${top}"] .msg-content`); await p.waitForTimeout(200)
ok('at the top of the list it drops inside the message, fully visible', (await tools(top).getAttribute('data-msg-tools')) === 'inside' && await tools(top).evaluate((n) => { const r = n.getBoundingClientRect(); return document.elementFromPoint(r.left + 10, r.top + 5)?.closest('[data-msg-tools]') === n }))

ok('no page errors', errors.length === 0, errors.join('; '))
await browser.close()
await finish()
