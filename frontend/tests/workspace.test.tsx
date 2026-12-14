import { readFileSync } from 'node:fs'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Approvals, ReviewModal } from '@/components/review'
import ThreadView from '@/components/thread'
import { AuditLog } from '@/components/audit'
import { Evaluations, Analytics } from '@/components/insights'
import { filterThreads, blank, dayKey, fields, getRoute, pending, primary } from '@/lib/inbox'
import { summarise } from '@/lib/stats'
import type { State } from '@/lib/types'

const state: State = JSON.parse(readFileSync('public/demo.json', 'utf8'))
const [thread] = state.threads
const events = state.audit.filter((e) => e.thread_id === thread.email.id)
function renderThread(full = false) {
  return render(
    <ThreadView
      t={thread}
      events={events}
      full={full}
      move={vi.fn()}
      index={0}
      count={2}
      readOnly={false}
      review={vi.fn()}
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
it('reports real eval failures and lets a reviewer inspect misses', () => {
  render(<Evaluations evals={{ ...state.evals, passed: false }} />)
  expect(screen.getByText('Check failed')).toBeVisible()
  fireEvent.click(screen.getByText('Inspect misses'))
  expect(screen.getByText(state.evals.misses[0].id)).toBeVisible()
})
