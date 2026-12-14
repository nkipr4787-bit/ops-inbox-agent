import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { primary, readyToSend, reviewLocally, sendLocally } from '../lib/inbox'
import { summarise } from '../lib/stats'
import type { Decision, State } from '../lib/types'

const demo: State = JSON.parse(readFileSync('public/demo.json', 'utf8'))
const refund = demo.threads[0]
const id = refund.email.id
const now = new Date('2026-12-14T13:00:00+11:00')

function review(input: Partial<Decision> = {}, state: State = demo) {
  return reviewLocally(state, id, { choice: 'approve', reason: '', ...input }, now)
}

describe('bundled inbox reviews', () => {
  it('records the review and simulated tool in order without changing the baseline', () => {
    const after = review()
    expect(after.threads[0].status).toBe('approved')
    expect(after.audit[0]).toMatchObject({
      actor: 'system',
      name: 'Action applied',
      at: now.toISOString(),
      metadata: { tool: 'create_refund_request', params: primary(refund).params, simulated: true },
    })
    expect(after.audit[1]).toMatchObject({ actor: 'human', name: 'Action approved' })
    expect(after.audit[0].id).toBe(after.audit[1].id + 1)
    expect(after.audit.slice(2)).toEqual(demo.audit)
    expect(refund.decision).toBeNull()
  })

  it('requires a rejection reason and leaves the action unapplied', () => {
    expect(() => review({ choice: 'reject', reason: '  ' })).toThrow(/reason/)
    const after = review({ choice: 'reject', reason: 'Check delivery date.' })
    expect(after.threads[0].status).toBe('rejected')
    expect(after.audit[0].detail).toBe('Check delivery date.')
    expect(after.audit.slice(1)).toEqual(demo.audit)
  })

  it('saves revised wording separately from the agent proposal and locked params', () => {
    const draft = refund.result.draft + '\nPlease keep the original packaging.'
    const description = 'Review the AUD 249 return.'
    const after = review({ choice: 'edit', draft, description })
    expect(after.threads[0].result).toEqual(refund.result)
    expect(after.threads[0].decision).toMatchObject({ choice: 'edit', draft, description })
    expect(after.audit[0].detail).toBe(description)
    expect(after.audit[0].metadata.params).toEqual(primary(refund).params)
  })

  it('blocks unchanged text, invented citations and new money amounts', () => {
    expect(() => review({ choice: 'edit' })).toThrow(/Change/)
    expect(() => review({ choice: 'edit', draft: 'No grounding.' })).toThrow(/citation/)
    const draft = refund.result.draft + ' [invented.md#one]'
    expect(() => review({ choice: 'edit', draft })).toThrow(/citation/)
    for (const description of ['Change to $1,000.', 'Change to USD 249.']) {
      expect(() => review({ choice: 'edit', description })).toThrow(/locked/)
    }
  })

  it('prevents repeat, missing or read-only decisions', () => {
    expect(() => review({}, review())).toThrow(/pending/)
    expect(() => review({}, { ...demo, threads: [] })).toThrow(/pending/)
    expect(() => review({}, { ...demo, read_only: true })).toThrow(/read-only/)
  })
})

describe('one-click draft simulation', () => {
  const draft = demo.threads.find((t) => t.status === 'drafted')!
  const draftId = draft.email.id

  it('records approval and a simulated send once without inflating estimated minutes', () => {
    const before = summarise(demo.threads)
    const after = sendLocally(demo, draftId, now)
    const stats = summarise(after.threads)
    expect(readyToSend(draft)).toBe(true)
    expect(stats.ready).toBe(before.ready - 1)
    expect(stats.resolved).toBe(before.resolved + 1)
    expect(stats.minutes).toBe(before.minutes)
    expect(after.threads.find((t) => t.email.id === draftId)).toMatchObject({
      result: draft.result,
      status: 'approved',
      decision: { choice: 'approve' },
    })
    expect(after.audit[0]).toMatchObject({
      actor: 'system',
      name: 'Simulated send',
      metadata: { tool: 'send_reply', params: { draft: draft.result.draft }, simulated: true },
    })
    expect(after.audit[1]).toMatchObject({
      actor: 'human',
      name: 'Draft approved',
      metadata: { original_action: primary(draft) },
    })
    expect(after.audit.slice(2)).toEqual(demo.audit)
    expect(() => sendLocally(after, draftId, now)).toThrow(/no draft/)
  })

  it('keeps drafts separate from the approval queue and refuses read-only sends', () => {
    expect(() => sendLocally({ ...demo, read_only: true }, draftId, now)).toThrow(/read-only/)
    expect(() => reviewLocally(demo, draftId, { choice: 'approve', reason: '' }, now)).toThrow(/pending/)
    for (const thread of demo.threads.filter((t) => t.status !== 'drafted')) {
      expect(() => sendLocally(demo, thread.email.id, now)).toThrow(/no draft/)
    }
  })

  it('excludes empty, mixed and sensitive proposals from the ready count', () => {
    const invalid = [
      { ...draft.result, draft: '  ' },
      { ...draft.result, actions: [primary(draft), primary(refund)] },
      { ...draft.result, actions: [{ ...primary(draft), kind: 'create_refund_request' }] },
    ].map((result) => ({ ...draft, result }))
    expect(summarise(invalid).ready).toBe(0)
    for (const thread of invalid) {
      expect(() => sendLocally({ ...demo, threads: [thread] }, draftId, now)).toThrow(/no draft/)
    }
  })
})
