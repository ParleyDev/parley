import { api } from './api'
import { t } from './i18n'
import { useStore } from '../store'

/** Where: a whole server (every channel, thread and post), or one DM or group chat. */
export type MineScope = { guild_id: string } | { channel_id: string }

/**
 * "Delete My Messages": counts what you've sent in `where`, asks, then deletes it all. Other people's messages stay.
 */
export async function deleteMyMessages(scope: MineScope, where: string): Promise<void> {
  const s = useStore.getState()
  const q = 'guild_id' in scope ? `guild_id=${scope.guild_id}` : `channel_id=${scope.channel_id}`
  let n: number
  try { n = (await api.get<{ count: number }>(`/users/@me/messages/count?${q}`)).count } catch (e) { s.pushToast((e as Error).message, 'error'); return }
  if (n === 0) { s.pushToast(t("You haven't sent any messages in {where}", { where })); return }
  s.openModal({
    kind: 'confirm', danger: true, confirmLabel: t('Delete My Messages'),
    title: t('Delete your messages in {where}', { where }),
    body: n === 1
      ? t("This deletes the 1 message you've sent in {where}. Everyone else's messages stay. This cannot be undone.", { where })
      : t("This deletes all {n} messages you've sent in {where}. Everyone else's messages stay. This cannot be undone.", { n: n.toLocaleString(), where }),
    action: async () => {
      try {
        const r = await api.post<{ deleted: number }>('/users/@me/messages/delete', scope)
        useStore.getState().pushToast(r.deleted === 1 ? t('1 message deleted') : t('{n} messages deleted', { n: r.deleted.toLocaleString() }))
      } catch (e) { useStore.getState().pushToast((e as Error).message, 'error') }
    },
  })
}
