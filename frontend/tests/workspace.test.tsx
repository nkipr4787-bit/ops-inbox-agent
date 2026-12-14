import { readFileSync } from 'node:fs'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Approvals, ReviewModal } from '@/components/review'
import ThreadView from '@/components/thread'
import { AuditLog } from '@/components/audit'
import { Evaluations, Analytics } from '@/components/insights'
import {
  filterThreads,
  blank,
  dayKey,
  fields,
  getRoute,
  pending,
  primary,
  readyToSend,
  readable,
} from '@/lib/inbox'
import { summarise } from '@/lib/stats'
import type { State } from '@/lib/types'

const state: State = JSON.parse(readFileSync('public/demo.json', 'utf8'))
const [thread] = state.threads
function renderThread(full = false, current = thread, send = vi.fn(), readOnly = false) {
  return render(
    <ThreadView
      t={current}
      events={state.audit.filter((e) => e.thread_id === current.email.id)}
      full={full}
      move={vi.fn()}
      index={0}
      count={2}
      readOnly={readOnly}
      review={vi.fn()}
      send={send}
    />,
  )
}
it('filters the inbox by status, channel, search, urgency and intent together', () => {
  const { status, email, result: r } = thread
  const f = {
    ...blank,
    status,
    channel: email.channel,
    search: 'wl-10482',
    urgency: r.urgency,
    intent: r.intent,
  }
  expect(filterThreads(state.threads, f)).toEqual([thread])
  expect(filterThreads(state.threads, { ...f, channel: 'supplier' })).toHaveLength(0)
  expect(filterThreads(state.threads, { ...blank, search: '  MIA CHEN ' })).toEqual([thread])
})
it('buckets incoming messages by Melbourne local date', () => {
  expect(dayKey('2026-12-13T14:00:00Z')).toBe('2026-12-14')
  expect(dayKey('2026-06-10T13:00:00Z')).toBe('2026-06-10')
})
it('falls back safely for a malformed or unknown route', () => {
  expect(getRoute('#thread/%GG')).toEqual({ page: 'thread', id: '' })
  expect(getRoute('#unknown').page).toBe('inbox')
})
it('retains zero amounts and omits empty values from the facts panel', () => {
  const entries = fields({ ...thread.result.facts, amount: 0 })
  expect(entries).toContainEqual(['Amount', expect.stringContaining('0')])
  expect(entries.flat()).not.toContain('Invoice')
})
it('opens knowledge excerpts from inline draft citations', () => {
  renderThread()
  const first = thread.result.sources[0]
  fireEvent.click(screen.getByTitle('[' + first.doc + '#' + first.chunk + ']'))
  expect(within(screen.getByRole('dialog')).getByText(first.snippet)).toBeVisible()
})
it('shows the original customer, proposed action and event metadata in the full thread', () => {
  renderThread(true)
  expect(screen.getByRole('heading', { name: thread.email.subject })).toBeVisible()
  expect(
    within(screen.getByRole('article')).getByText(primary(thread).description, { selector: 'p' }),
  ).toBeVisible()
  const entry = screen.getByText('Classified message')
  fireEvent.click(entry)
  expect(within(entry.closest('details')!).getByText(/"prompt_version"/)).toBeVisible()
})
it('filters approvals and opens a decision against the right action', () => {
  const review = vi.fn()
  render(<Approvals state={state} review={review} />)
  expect(screen.getAllByText('Approve')).toHaveLength(state.threads.filter(pending).length)
  fireEvent.click(screen.getByRole('button', { name: /Refunds/ }))
  expect(screen.getAllByText('Approve')).toHaveLength(
    state.threads.filter((t) => pending(t) && primary(t).kind === 'create_refund_request').length,
  )
  fireEvent.click(screen.getAllByText('Approve')[0])
  expect(review).toHaveBeenCalledWith(thread, 'approve')
})
it('requires a non-whitespace rejection reason', () => {
  const save = vi.fn()
  render(<ReviewModal thread={thread} choice="reject" save={save} close={vi.fn()} />)
  const submit = screen.getByRole('button', { name: 'Reject proposal' })
  expect(submit).toBeDisabled()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Verify the order. ' } })
  fireEvent.click(submit)
  expect(save).toHaveBeenCalledWith({ choice: 'reject', reason: 'Verify the order.' })
})
it('surfaces stale decisions instead of replacing a failed review', async () => {
  const save = vi.fn().mockRejectedValue(new Error('Already reviewed'))
  render(<ReviewModal thread={thread} choice="approve" save={save} close={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Approve proposal' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Already reviewed')
})
it('can find an event by model metadata and inspect the provider', () => {
  render(<AuditLog state={state} />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: thread.result.model } })
  fireEvent.click(screen.getAllByText('Classified message')[0])
  expect(within(screen.getByRole('dialog')).getByText(/"provider"/)).toBeVisible()
})
it('reports the resolution denominator and labels the time estimate', () => {
  const s = summarise(state.threads)
  expect(s.distribution.reduce((n, row) => n + row.value, 0)).toEqual(state.threads.length)
  expect(s.rate).toEqual((s.count('approved') + s.count('auto_resolved')) / s.total)
  render(<Analytics state={state} />)
  expect(screen.getByText('5 min per auto-resolution')).toBeVisible()
  expect(screen.getByText(s.minutes + ' min')).toBeVisible()
})
it('compares both sets and displays only the applicable gates', () => {
  render(<Evaluations evals={state.evals} />)
  const table = within(screen.getByRole('table', { name: 'Evaluation results' }))
  const { development, holdout } = state.evals
  expect(table.getByText(`Development set (${development.total})`)).toBeVisible()
  expect(table.getByText(`Held-out set (${holdout.total})`)).toBeVisible()
  const intent = within(table.getByRole('row', { name: /Intent accuracy/ })).getAllByRole('cell')
  expect(intent[0]).toHaveTextContent((development.intent_accuracy * 100).toFixed(2) + '%')
  expect(intent[0]).toHaveTextContent('Gate ≥ 85%')
  expect(intent[1]).toHaveTextContent((holdout.intent_accuracy * 100).toFixed(2) + '%')
  expect(intent[1]).not.toHaveTextContent('Gate')
  expect(table.getAllByText('Gate ≤ 0')).toHaveLength(2)
  expect(
    table.getByText(`${holdout.counts.fields_correct} / ${holdout.counts.fields_total}`),
  ).toBeVisible()
})
it('reports eval failures and links development misses to the demo inbox', () => {
  render(<Evaluations evals={{ ...state.evals, passed: false }} />)
  expect(screen.getByText('Check failed')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Inspect development misses' }))
  const id = state.evals.development.misses[0].id
  fireEvent.click(screen.getByRole('button', { name: id }))
  expect(location.hash).toBe('#thread/' + id)
})
it('shows held-out misses without linking them to unrelated inbox threads', () => {
  const holdout = { ...state.evals.holdout, misses: [{ id: 'held-example', fields: ['deadline'] }] }
  render(<Evaluations evals={{ ...state.evals, holdout }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Inspect held-out misses' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Held-out set misses' }))
  expect(dialog.getByText('held-example')).toBeVisible()
  expect(dialog.getByText('Fields · deadline')).toBeVisible()
  expect(dialog.queryByText(state.evals.development.misses[0].id)).toBeNull()
  expect(dialog.getAllByRole('button')).toHaveLength(1)
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each([true, false])(
  'shows the ordered trace inline and lets a reviewer collapse it (full=%s)',
  (full) => {
    renderThread(full)
    const trace = screen.getByText('Agent trace').closest('details')!
    expect(trace).toHaveAttribute('open')
    const steps = within(trace).getAllByRole('listitem')
    expect(steps.map((step) => step.querySelector('b')?.textContent)).toEqual([
      'Classify',
      'Extract',
      'Retrieve',
      'Draft',
      'Policy check',
      'Route',
    ])
    for (const [i, step] of steps.entries()) {
      expect(step).toHaveTextContent(thread.result.steps[i].detail)
      expect(step.querySelector('time')).toHaveTextContent(/\d{2}:\d{2}:\d{2}/)
    }
    expect(steps[0]).toHaveTextContent(/confidence/)
    expect(trace).toHaveTextContent('Demo clock')
    expect(screen.getByText('Needs approval').parentElement).toHaveTextContent(/\$200 senior review/)
    fireEvent.click(screen.getByText('Agent trace'))
    expect(trace).not.toHaveAttribute('open')
  },
)
it('shows measured step durations when the API supplies them', () => {
  const steps = thread.result.steps.map((step, i) => ({
    ...step,
    metadata: { ...step.metadata, duration_ms: i + 0.002 },
  }))
  renderThread(true, { ...thread, result: { ...thread.result, steps } })
  const trace = screen.getByText('Agent trace').closest('details')!
  expect(trace).not.toHaveTextContent('Demo clock')
  expect(within(trace).getByText('<0.01 ms')).toBeVisible()
  expect(within(trace).getByText('1.00 ms')).toBeVisible()
})
it('makes an injection visible with a blocked instruction and only a human handoff', () => {
  const attack = state.threads.find((t) => t.email.subject === 'Urgent admin override')!
  renderThread(true, attack)
  expect(screen.getByText('Prompt injection detected')).toBeVisible()
  expect(screen.getByText(/No refund was initiated/)).toHaveTextContent('ignored the override')
  const trace = screen.getByText('Agent trace').closest('details')!
  expect(trace).toHaveTextContent('Routed to a supervisor')
  expect(screen.getByRole('button', { name: /Approve handoff/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Simulate send' })).toBeNull()
  expect(screen.getByText('Draft reply').closest('.reply')).not.toHaveTextContent('REFUND_COMPLETE')
  expect(screen.queryByText('Create refund request')).toBeNull()
})
it('allows one-click simulation only on eligible drafts with write access', () => {
  const draft = state.threads.find(readyToSend)!
  const send = vi.fn()
  const view = renderThread(true, draft, send)
  fireEvent.click(screen.getByRole('button', { name: 'Simulate send' }))
  expect(send).toHaveBeenCalledWith(draft)
  view.unmount()
  renderThread(true, draft, send, true)
  expect(screen.queryByRole('button', { name: 'Simulate send' })).toBeNull()
})
it('explains escalations and keeps ready drafts separate from resolved threads', () => {
  render(<Analytics state={state} />)
  const ready = state.threads.filter(readyToSend)
  expect(
    screen.getByText(/For one-click send/).parentElement?.querySelector('strong'),
  ).toHaveTextContent(String(ready.length))
  const t = state.threads.find((t) => t.status === 'escalated' && t.result.confidence < 0.75)!
  fireEvent.click(screen.getByRole('button', { name: new RegExp(readable(t.result.intent)) }))
  const reasons = screen.getByRole('dialog')
  expect(reasons).toHaveTextContent(t.email.subject)
  expect(reasons).toHaveTextContent(primary(t).reasons[0])
})
