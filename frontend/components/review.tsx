import { useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleCheckBig,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { calendar, clock, primary, pending } from '@/lib/inbox'
import type { Decision, State, Thread } from '@/lib/types'
import { Avatar, Modal, Urgency, Intent, goThread } from './ui'
import { DecisionButtons, type Review } from './thread'

export type ReviewItem = { thread: Thread; choice: Decision['choice'] }
type ReviewProps = ReviewItem & { close: () => void; save: (d: Decision) => Promise<void> }
export function ReviewModal({ thread: t, choice, close, save }: ReviewProps) {
  const a = primary(t)
  const [draft, setDraft] = useState(t.result.draft)
  const [desc, setDesc] = useState(a.description)
  const [reason, setReason] = useState('')
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const edit = choice === 'edit',
    reject = choice === 'reject'
  return (
    <Modal
      title={edit ? 'Edit and approve' : reject ? 'Reject proposal' : 'Approve proposal'}
      close={() => {
        if (!busy) close()
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await save({
              choice,
              reason: reason.trim(),
              ...(edit ? { draft: draft.trim() || undefined, description: desc.trim() } : {}),
            })
          } catch (err) {
            fail((err as Error).message)
            setBusy(false)
          }
        }}
      >
        <div className="inset">
          <b>{t.email.subject}</b>
          <p>
            {t.email.sender} · {a.description}
          </p>
          {a.reasons.map((reason) => (
            <small key={reason}>{reason}</small>
          ))}
        </div>
        {edit ? (
          <>
            <label>
              Action description
              <textarea
                required
                rows={2}
                value={desc}
                maxLength={1000}
                onChange={(e) => setDesc(e.target.value)}
              />
            </label>
            {t.result.draft && (
              <label>
                Reply
                <textarea
                  required
                  rows={7}
                  maxLength={12000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </label>
            )}
            <small>Keep policy citations intact. Amounts and tool parameters stay locked.</small>
          </>
        ) : (
          t.result.draft && (
            <details>
              <summary>
                View draft <ChevronDown size={16} />
              </summary>
              <p className="body">{t.result.draft}</p>
            </details>
          )
        )}
        <label>
          {reject ? 'Reason for rejection' : 'Reviewer note (optional)'}
          <textarea
            rows={2}
            maxLength={1000}
            placeholder={reject ? 'Explain what needs to change' : 'Add context for the audit log'}
            required={reject}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <small>Simulated decision only. No emails or payments are sent.</small>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button className="btn" type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            className={'btn ' + (reject ? 'danger' : 'primary')}
            disabled={busy || (reject && !reason.trim())}
          >
            {reject ? <X /> : <Check />}
            {busy
              ? 'Saving…'
              : edit
                ? 'Save and approve'
                : reject
                  ? 'Reject proposal'
                  : 'Approve proposal'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function Approvals({ state, review }: { state: State; review: Review }) {
  const rows = state.threads.filter(pending)
  const [filter, setFilter] = useState('all')
  const [priority, setPriority] = useState(false)
  const tabs = [
    ['all', 'All pending'],
    ['create_refund_request', 'Refunds'],
    ['escalate_to_human', 'Escalations'],
    ['other', 'Other'],
  ]
  const matches = (t: Thread, key: string) =>
    key === 'all' ||
    (key === 'other'
      ? !tabs.slice(1, 3).some(([kind]) => kind === primary(t).kind)
      : primary(t).kind === key)
  const rank = { critical: 0, high: 1, normal: 2, low: 3 }
  const visible = rows.filter((t) => matches(t, filter))
  if (priority) visible.sort((a, b) => rank[a.result.urgency] - rank[b.result.urgency])
  return (
    <div className="page">
      <div className="page-inner">
        <div className="heading">
          <div>
            <h1>Approval queue</h1>
            <p>Review flagged actions before the agent can apply them.</p>
          </div>
          <button className="btn" onClick={() => setPriority(!priority)}>
            <SlidersHorizontal />
            {priority ? 'Urgent first' : 'Newest first'}
          </button>
        </div>
        <div className="tabs filters">
          {tabs.map(([key, label]) => {
            const n = rows.filter((t) => matches(t, key)).length
            return n || key === filter ? (
              <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>
                {label} <span>{n}</span>
              </button>
            ) : null
          })}
        </div>
        <div className="queue">
          {visible.map((t) => {
            const a = primary(t)
            return (
              <div className="card proposal" key={t.email.id}>
                <div className="line">
                  <Avatar email={t.email} />
                  <div>
                    <button className="open-mail" onClick={() => goThread(t.email.id)}>
                      {t.email.subject}
                      <ArrowUpRight />
                    </button>
                    <small>
                      {t.email.sender} · {calendar(t.email.received_at)}, {clock(t.email.received_at)}
                    </small>
                  </div>
                  <div className="line push">
                    <Intent type={t.result.intent} />
                    <Urgency level={t.result.urgency} />
                  </div>
                </div>
                <div className="reason">
                  <ShieldCheck />
                  <div>
                    <b>{a.description}</b>
                    <p>{a.reasons.join(' ')}</p>
                  </div>
                </div>
                <div className="line spread">
                  <button className="text-link" onClick={() => goThread(t.email.id)}>
                    View thread <ArrowUpRight />
                  </button>
                  <DecisionButtons thread={t} review={review} readOnly={state.read_only} />
                </div>
              </div>
            )
          })}
          {visible.length === 0 && (
            <div className="empty">
              <CircleCheckBig />
              No actions left in this view.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
