import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../store'
import type { VoiceState } from './types'
import { voice } from './voice'
import { t } from './i18n'
import { shownName } from './names'

/*
 * Raised hands in voice channels and calls (Teams' "Raise hand"). Each person's hand is part of their voice state
 * (`hand_raised_at`), so everyone in the call sees it, in the order raised. A stage's audience asks to speak with its
 * own hand (`request_to_speak`), not this one.
 */

/** Stages and studio projects have the audience hand instead. */
export const handsIn = (kind: string | undefined) => kind !== 'stage' && kind !== 'project'

/** Everyone in `channelId` with a hand up, first raised first. */
export function useRaisedHands(channelId: string | null): VoiceState[] {
  return useStore(useShallow((s) => (channelId ? raised(Object.values(s.voiceStates), channelId) : [])))
}
export function raised(states: VoiceState[], channelId: string): VoiceState[] {
  return states.filter((v) => v.channel_id === channelId && v.hand_raised_at).sort((a, b) => a.hand_raised_at!.localeCompare(b.hand_raised_at!))
}

/** Your own hand, raised or lowered (the shortcut and the call bar's button). */
export function toggleHand() {
  const s = useStore.getState()
  const mine = s.user ? s.voiceStates[s.user.id] : undefined
  if (!mine?.channel_id || !handsIn((s.channels[mine.channel_id] ?? s.dms[mine.channel_id])?.kind)) return
  voice.setHand(!mine.hand_raised_at)
}

/** How long you speak (in all, pauses aside) before your hand comes down by itself. */
const SPOKE_MS = 2000

/**
 * Started once: a notice when someone else in your call raises their hand, and your own hand lowered once you have
 * spoken for a couple of seconds (you've had your turn), as Teams does.
 */
export function watchHands() {
  // Speaking time since the hand went up; the timer fires when the rest of SPOKE_MS has been spoken.
  let spoken = 0, since = 0, timer: ReturnType<typeof setTimeout> | null = null
  const stop = () => { if (timer) clearTimeout(timer); timer = null; if (since) spoken += Date.now() - since; since = 0 }
  const reset = () => { stop(); spoken = 0 }
  useStore.subscribe((s, prev) => {
    const me = s.user?.id
    if (!me) return
    const mine = s.voiceStates[me]
    const channel = mine?.channel_id
    if (!channel) { reset(); return }
    if (s.voiceStates !== prev.voiceStates) {
      for (const v of Object.values(s.voiceStates)) {
        if (v.user_id === me || v.channel_id !== channel || !v.hand_raised_at) continue
        const was = prev.voiceStates[v.user_id]
        if (was?.channel_id === channel && was.hand_raised_at) continue
        const guild = (s.channels[channel] ?? s.dms[channel])?.guild_id ?? null
        const member = guild ? s.members[guild]?.[v.user_id] : undefined
        const name = shownName(s.users[v.user_id] ?? member, member, s.notes[v.user_id]?.nickname) || t('Someone')
        s.pushToast(t('✋ {name} raised their hand', { name }))
      }
    }
    if (!mine.hand_raised_at) { reset(); return }
    if (!s.speaking[me]) { stop(); return }
    if (timer) return
    since = Date.now()
    timer = setTimeout(() => {
      timer = null; since = 0; spoken = 0
      const now = useStore.getState()
      if (!now.user || !now.voiceStates[now.user.id]?.hand_raised_at) return
      voice.setHand(false)
      now.pushToast(t('Your hand was lowered because you spoke.'))
    }, Math.max(0, SPOKE_MS - spoken))
  })
}
