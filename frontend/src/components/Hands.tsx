import { Hand } from 'lucide-react'
import { useState } from 'react'
import { useStore } from '../store'
import { api } from '../lib/api'
import { useRaisedHands } from '../lib/hands'
import { useKeybindMap } from '../lib/keybinds'
import { has, P } from '../lib/perms'
import { myChannelPerms } from '../store'
import { voice } from '../lib/voice'
import { t, useT } from '../lib/i18n'
import { shownName } from '../lib/names'
import { ControlButton } from './CallControls'
import Avatar from './Avatar'

/*
 * Raised hands in voice channels and DM calls (see lib/hands): the call bar's button, a badge on each raised hand's
 * tile with its place in the queue, and a header chip listing them in order. Moderators (Mute Members; a group DM's
 * owner) lower anyone's hand, or all of them.
 */

/** May you lower other people's hands in this call? */
export function useLowersHands(channelId: string): boolean {
  return useStore((s) => {
    const dm = s.dms[channelId]
    if (dm) return !!s.user && dm.owner_id === s.user.id
    return has(myChannelPerms(s, channelId), P.MUTE_MEMBERS)
  })
}

export async function lowerHand(channelId: string, userId: string) {
  const s = useStore.getState()
  if (userId === s.user?.id) { voice.setHand(false); return }
  try { await api.delete(`/channels/${channelId}/voice/hands/${userId}`) } catch (e) { s.pushToast((e as Error).message, 'error') }
}

/** Raise Hand / Lower Hand in the call bar. */
export function HandButton() {
  useT()
  const up = useStore((s) => !!(s.user && s.voiceStates[s.user.id]?.hand_raised_at))
  const keys = useKeybindMap().toggleHand
  return (
    <ControlButton label={up ? 'Lower Hand' : 'Raise Hand'} on={up} keys={keys || null} onClick={() => voice.setHand(!up)} data-call-hand={up ? 'up' : 'down'}>
      <Hand size={20} />
    </ControlButton>
  )
}

/** On a raised hand's tile: the hand and its place in the queue. */
export function HandBadge({ channelId, userId }: { channelId: string; userId: string }) {
  const hands = useRaisedHands(channelId)
  const at = hands.findIndex((v) => v.user_id === userId)
  if (at < 0) return null
  return (
    <span className="absolute left-2 top-2 z-10 flex items-center gap-1 rounded-md bg-warn px-1.5 py-0.5 text-xs font-bold text-black shadow" title={t('Raised hand #{n}', { n: at + 1 })} data-hand-badge={at + 1}>
      <Hand size={13} />{at + 1}
    </span>
  )
}

/** The header's "✋ 2": who has a hand up, in order, with Lower for yourself (and everyone, for moderators). */
export function RaisedHands({ channelId, guildId, up = false }: { channelId: string; guildId: string | null; up?: boolean }) {
  useT()
  const hands = useRaisedHands(channelId)
  const [open, setOpen] = useState(false)
  const me = useStore((s) => s.user)
  const users = useStore((s) => s.users)
  const members = useStore((s) => (guildId ? s.members[guildId] : undefined))
  const notes = useStore((s) => s.notes)
  const mod = useLowersHands(channelId)
  const pushToast = useStore((s) => s.pushToast)
  if (!hands.length) return null
  const lowerAll = async () => {
    setOpen(false)
    try { await api.delete(`/channels/${channelId}/voice/hands`) } catch (e) { pushToast((e as Error).message, 'error') }
  }
  return (
    <span className="relative flex shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex h-7 items-center gap-1 rounded-full bg-warn/20 px-2.5 text-xs font-bold text-warn hover:bg-warn/30" aria-expanded={open} title={t('Raised hands')} data-raised-hands={hands.length}>
        <Hand size={14} />{hands.length}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className={`pop absolute right-0 z-40 w-64 ${up ? 'bottom-full mb-2' : 'top-full mt-2'} max-w-[calc(100vw-16px)] rounded-xl border border-line bg-bg-1 p-2 shadow-2xl`} data-raised-hands-list>
            <div className="px-1 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-text-2">{t('Raised hands — {n}', { n: hands.length })}</div>
            {hands.map((v, i) => {
              const u = users[v.user_id] ?? (me?.id === v.user_id ? me : undefined)
              const name = shownName(u ?? members?.[v.user_id], members?.[v.user_id], notes[v.user_id]?.nickname) || t('Someone')
              const mine = v.user_id === me?.id
              return (
                <div key={v.user_id} className="flex items-center gap-2 rounded-md px-1 py-1" data-raised-hand={v.user_id}>
                  <span className="w-4 text-right text-xs font-bold text-text-2">{i + 1}</span>
                  {u ? <Avatar user={u} size={24} /> : <span className="h-6 w-6 rounded-full bg-bg-4" />}
                  <span className="min-w-0 flex-1 truncate text-sm">{mine ? t('{name} (you)', { name }) : name}</span>
                  {(mine || mod) && <button type="button" onClick={() => void lowerHand(channelId, v.user_id)} className="rounded-md px-2 py-0.5 text-xs font-semibold text-text-1 hover:bg-bg-3 hover:text-text-0" data-lower-hand={v.user_id}>{t('Lower')}</button>}
                </div>
              )
            })}
            {mod && hands.length > 1 && <button type="button" onClick={() => void lowerAll()} className="mt-1 w-full rounded-md px-2 py-1.5 text-left text-sm font-semibold text-text-1 hover:bg-bg-3 hover:text-text-0" data-lower-all-hands>{t('Lower all hands')}</button>}
          </div>
        </>
      )}
    </span>
  )
}
