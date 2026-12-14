import { dayKey, queues, readyToSend } from './inbox'
import type { Thread } from './types'

export function summarise(threads: Thread[]) {
  const distribution = queues.map((key) => ({
    key,
    value: threads.filter((t) => t.status === key).length,
  }))
  const total = threads.length
  const count = (key: string) => distribution.find((row) => row.key === key)?.value || 0
  const resolved = count('auto_resolved') + count('approved')
  const escalations = new Map<string, number>()
  const daily = new Map<string, { customer: number; supplier: number; ops: number }>()
  for (const { email: e, result: r, status } of threads) {
    const date = dayKey(e.received_at)
    const volume = daily.get(date) ?? { customer: 0, supplier: 0, ops: 0 }
    volume[e.channel]++
    daily.set(date, volume)
    if (status === 'escalated') escalations.set(r.intent, (escalations.get(r.intent) || 0) + 1)
  }
  return {
    distribution,
    total,
    resolved,
    ready: threads.filter(readyToSend).length,
    rate: total ? resolved / total : 0,
    minutes: count('auto_resolved') * 5,
    volume: [...daily].sort(([a], [b]) => a.localeCompare(b)),
    escalations: [...escalations].sort((a, b) => b[1] - a[1]),
    count,
  }
}
