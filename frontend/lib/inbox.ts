import type { Audit, Decision, Email, Facts, Page, State, Status, Thread } from './types'

export const statusNames: Record<Status, string> = {
  awaiting_approval: 'Awaiting approval',
  escalated: 'Escalated',
  drafted: 'Drafted',
  auto_resolved: 'Auto-resolved',
  approved: 'Approved',
  rejected: 'Rejected',
}
export const queues: Status[] = [
  'awaiting_approval',
  'escalated',
  'auto_resolved',
  'drafted',
  'approved',
  'rejected',
]
export const readable = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
export const pending = (t: Thread) => ['awaiting_approval', 'escalated'].includes(t.status)
export function readyToSend({ status, result, decision }: Thread) {
  // Keep aligned with ready_to_send in backend/app/service.py.
  const { actions, draft } = result
  return (
    status === 'drafted' &&
    !decision &&
    !!draft.trim() &&
    actions.length === 1 &&
    actions[0].verdict === 'draft' &&
    ['draft_reply', 'request_missing_document', 'chase_supplier'].includes(actions[0].kind)
  )
}
export const primary = (t: Thread) =>
  t.result.actions.find((a) => a.verdict === 'approval') || t.result.actions[0]
export const percent = (score: number) => Math.round(score * 1000) / 10 + '%'
const zone = 'Australia/Melbourne'
export const calendar = (iso: string) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: zone, day: 'numeric', month: 'short' }).format(
    new Date(iso),
  )
export const clock = (iso: string, seconds = false) =>
  new Intl.DateTimeFormat('en-AU', {
    timeZone: zone,
    hour: 'numeric',
    hour12: !seconds,
    minute: '2-digit',
    second: seconds ? '2-digit' : undefined,
  })
    .format(new Date(iso))
    .replace(/\s/g, ' ')
export const dayKey = (iso: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date(iso))
export function fields(f: Facts) {
  const entries = [
    ['Order', f.order_number],
    ['Invoice', f.invoice_number],
    [
      'Amount',
      f.amount === null
        ? null
        : new Intl.NumberFormat('en-AU', {
            style: 'currency',
            currency: f.currency || 'AUD',
            currencyDisplay: 'code',
            minimumFractionDigits: 0,
            maximumFractionDigits: 2,
          }).format(f.amount),
    ],
    ['Deadline', f.deadline],
    ['SKU', f.skus.join(', ')],
    ['Missing', f.missing_documents.join(', ')],
    ['Date', f.dates.map(calendar).join(', ')],
    ['Sentiment', readable(f.sentiment)],
  ]
  return entries.filter((pair): pair is string[] => Boolean(pair[1]))
}
export type Filters = {
  channel: string
  search: string
  urgency: string
  status: string
  intent: string
}
export const blank: Filters = { channel: 'all', search: '', urgency: '', status: '', intent: '' }
export function filterThreads(threads: Thread[], f: Filters) {
  const q = f.search.toLowerCase().trim()
  return threads.filter(
    ({ result: r, status, email: e }) =>
      (!f.status || status === f.status) &&
      (!f.urgency || r.urgency === f.urgency) &&
      (!f.intent || r.intent === f.intent) &&
      (f.channel === 'all' || e.channel === f.channel) &&
      (!q ||
        [e.sender, e.address, e.subject, e.body, readable(r.intent), ...Object.values(r.facts)]
          .join(' ')
          .toLowerCase()
          .includes(q)),
  )
}
export const channels: Array<[Email['channel'] | 'all', string]> = [
  ['all', 'All'],
  ['customer', 'Customers'],
  ['supplier', 'Suppliers'],
  ['ops', 'Ops'],
]
export function getRoute(hash: string) {
  const [page, id] = hash.substring(1).split('/')
  const valid: Page[] = ['inbox', 'approvals', 'analytics', 'evals', 'audit', 'thread']
  return { page: valid.find((p) => p === page) ?? 'inbox', id: id && /^[\w-]+$/.test(id) ? id : '' }
}
export const api = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '')
export async function request(path: string, data?: unknown): Promise<State> {
  const res = await fetch(path, {
    cache: 'no-store',
    ...(data
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : {}),
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(
      typeof body?.detail === 'string'
        ? body.detail
        : 'Could not save. Refresh the inbox and try again.',
    )
  }
  const state = await res.json()
  if (!state.threads?.length || !state.audit || !state.evals?.development || !state.evals.holdout)
    throw new Error('Inbox data is missing.')
  return state
}

// Match the API's edit checks in the bundled demo. Only the original tool
// parameters can be applied, regardless of the wording a reviewer approves.
function amounts(text: string) {
  const aliases: Record<string, string> = {
    $: 'AUD',
    A$: 'AUD',
    US$: 'USD',
    NZ$: 'NZD',
    '£': 'GBP',
    '€': 'EUR',
  }
  const pattern = /(A\$|US\$|NZ\$|\$|AUD|USD|NZD|GBP|EUR|£|€)\s*([0-9][0-9,]*(?:\.\d+)?)/gi
  return Array.from(text.matchAll(pattern), ([, prefix, number]) => {
    const code = prefix.toUpperCase()
    return (aliases[code] ?? code) + Number(number.replaceAll(',', ''))
  })
}

function checkEdit(thread: Thread, decision: Decision) {
  const action = primary(thread)
  const { draft: original, sources, facts } = thread.result
  const draft = decision.draft ?? original
  const description = decision.description ?? action.description
  if (description === action.description && draft === original) {
    throw new Error('Change the draft or description before approving the edit.')
  }
  if (sources.length && original) {
    const valid = new Set(sources.map((s) => '[' + s.doc + '#' + s.chunk + ']'))
    const citations = draft.match(/\[[^\[\]]+#[^\[\]]+\]/g)
    if (!citations || citations.some((c) => !valid.has(c))) {
      throw new Error('Keep a valid policy citation in the reply.')
    }
  }
  const allowed = new Set(amounts(original + ' ' + action.description))
  if (facts.amount !== null) allowed.add((facts.currency ?? 'AUD') + facts.amount)
  if (amounts(draft + ' ' + description).some((value) => !allowed.has(value))) {
    throw new Error('Amounts are locked. Reject the proposal if the amount is wrong.')
  }
}

export function reviewLocally(state: State, id: string, input: Decision, now: Date): State {
  if (state.read_only) throw new Error('This inbox is read-only.')
  const thread = state.threads.find((t) => t.email.id === id)
  if (!thread || thread.decision || !pending(thread) || primary(thread).verdict !== 'approval') {
    throw new Error('This action is no longer pending.')
  }
  const decision: Decision = {
    choice: input.choice,
    reason: input.reason.trim(),
    draft: input.draft?.trim() ?? null,
    description: input.description?.trim() ?? null,
  }
  const { choice, reason, draft, description } = decision
  if (choice === 'reject' && !reason) throw new Error('Include a reason for rejection.')
  if (description === '' || draft === '') throw new Error('Edited text cannot be empty.')
  if (choice !== 'edit' && (draft || description)) throw new Error('Use edit to change the proposal.')
  if (choice === 'edit') checkEdit(thread, decision)
  return recordDecision(state, thread, decision, now)
}

export function sendLocally(state: State, id: string, now: Date): State {
  if (state.read_only) throw new Error('This inbox is read-only.')
  const thread = state.threads.find((t) => t.email.id === id)
  if (!thread || !readyToSend(thread)) throw new Error('This thread has no draft ready to send.')
  return recordDecision(
    state,
    thread,
    {
      choice: 'approve',
      reason: 'Approved the draft for simulated delivery.',
      draft: null,
      description: null,
    },
    now,
  )
}

function recordDecision(state: State, thread: Thread, decision: Decision, now: Date): State {
  const { choice, reason, description } = decision
  const action = primary(thread)
  const send = action.verdict === 'draft'
  const event = { thread_id: thread.email.id, at: now.toISOString() }
  const nextId = state.audit.reduce((max, e) => Math.max(max, e.id), 0) + 1
  const names = { approve: 'Action approved', edit: 'Edited and approved', reject: 'Action rejected' }
  const audit: Audit[] = [
    {
      ...event,
      id: nextId,
      actor: 'human',
      name: send ? 'Draft approved' : names[choice],
      detail: reason || description || action.description,
      metadata: { decision, original_action: action, reviewer: 'Demo senior reviewer', simulated: true },
    },
  ]
  if (choice !== 'reject')
    audit.unshift({
      ...event,
      id: nextId + 1,
      actor: 'system',
      name: send ? 'Simulated send' : 'Action applied',
      detail: send
        ? 'Reply recorded in the demo. No email was sent.'
        : description || action.description,
      metadata: {
        tool: send ? 'send_reply' : action.kind,
        params: send ? { draft: thread.result.draft } : action.params,
        verdict: action.verdict,
        simulated: true,
      },
    })
  const status = choice === 'reject' ? 'rejected' : 'approved'
  return {
    ...state,
    threads: state.threads.map((t) => (t === thread ? { ...thread, status, decision } : t)),
    audit: [...audit, ...state.audit],
  }
}
