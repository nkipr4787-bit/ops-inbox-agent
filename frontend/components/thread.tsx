import { useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ShieldCheck,
  SquareArrowOutUpRight,
  BookOpen,
  Copy,
  Check,
  X,
  PenLine,
  ListChecks,
  ArrowUpRight,
  Mail,
  FileText,
  History,
  ScanText,
  ChevronsUpDown,
  CircleCheck,
  Info,
} from 'lucide-react'
import { calendar, clock, fields, pending, percent, primary, readable } from '@/lib/inbox'
import type { Thread, Source, Audit, Decision } from '@/lib/types'
import { Avatar, Intent, Modal, StatusTag, Timeline, Urgency, goThread } from './ui'

export type Review = (t: Thread, choice: Decision['choice']) => void
export function DecisionButtons({
  thread,
  review,
  readOnly,
}: {
  thread: Thread
  review: Review
  readOnly: boolean
}) {
  if (readOnly)
    return (
      <span className="line">
        <Info size={16} /> Read-only
      </span>
    )
  return (
    <div className="actions">
      <button className="btn reject" onClick={() => review(thread, 'reject')}>
        <X />
        Reject
      </button>
      <button className="btn" onClick={() => review(thread, 'edit')}>
        <PenLine />
        Edit
      </button>
      <button className="btn primary" onClick={() => review(thread, 'approve')}>
        <Check />
        Approve
      </button>
    </div>
  )
}
export function Sources({ sources }: { sources: Source[] }) {
  return (
    <div className="sources">
      {sources.map((s, i) => (
        <div className="source" key={i}>
          <div className="line">
            <span className="cite">{i + 1}</span>
            <b>{s.title}</b>
          </div>
          <p>{s.snippet}</p>
          <code>
            {s.doc}#{s.chunk}
          </code>
        </div>
      ))}
    </div>
  )
}
function Reply({ thread: t, show }: { thread: Thread; show: () => void }) {
  const { result: r } = t
  const draft = t.decision?.draft || r.draft
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setManual(true)
    }
  }
  if (!draft)
    return (
      <div className="line muted">
        <Mail />
        Reply withheld by policy
      </div>
    )
  return (
    <div className="reply">
      <div className="line">
        <PenLine />
        <h3>Draft reply</h3>
        {r.sources.length > 0 && (
          <button className="source-link" onClick={show}>
            <BookOpen />
            {r.sources.length} {r.sources.length === 1 ? 'source' : 'sources'}
          </button>
        )}
        <button title="Copy draft" className="icon" aria-label="Copy draft" onClick={copy}>
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      <div className="body">
        {draft.split(/\n\s*\n/).map((paragraph, p) => (
          <p key={p}>
            {paragraph.split(/(\[[^\[\]\n]+#[^\[\]\n]+\])/).map((part, i) => {
              const n = r.sources.findIndex((s) => '[' + s.doc + '#' + s.chunk + ']' === part)
              return n === -1 ? (
                part
              ) : (
                <button key={i} className="cite" onClick={show} title={part}>
                  {n + 1}
                </button>
              )
            })}
          </p>
        ))}
      </div>
      {manual && (
        <Modal title="Copy draft" close={() => setManual(false)}>
          <textarea readOnly rows={9} defaultValue={draft} onFocus={(e) => e.target.select()} />
        </Modal>
      )}
    </div>
  )
}
export function FactsList({ thread: t, compact = false }: { thread: Thread; compact?: boolean }) {
  return (
    <dl className={compact ? 'facts horizontal' : 'facts'}>
      {fields(t.result.facts).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
function Context({ t, events }: { t: Thread; events: Audit[] }) {
  const r = t.result
  return (
    <section className="context" aria-label="Agent details">
      <div>
        <h3>
          <ScanText />
          Extracted facts
        </h3>
        <FactsList thread={t} />
      </div>
      {!!r.sources.length && (
        <div>
          <h3>
            <BookOpen />
            Knowledge sources <span>{r.sources.length}</span>
          </h3>
          <Sources sources={r.sources} />
        </div>
      )}
      <div>
        <h3>
          <History />
          Audit timeline
        </h3>
        <Timeline events={events} />
      </div>
    </section>
  )
}
type ThreadProps = {
  t: Thread
  events: Audit[]
  full: boolean
  move: (offset: number) => void
  index: number
  count: number
  readOnly: boolean
  review: Review
}
export default function ThreadView({
  t,
  events,
  full,
  move,
  index,
  count,
  readOnly,
  review,
}: ThreadProps) {
  const { email: e, result: r } = t
  const [panel, showPanel] = useState<'sources' | 'trace' | 'actions' | null>(null)
  const a = primary(t)
  const waiting = pending(t)
  const assessment = (
    <div className="assessment">
      {r.actions.map((action, i) => (
        <div key={i}>
          <div className="line spread">
            <b>{readable(action.kind)}</b>
            <span className={'tag ' + (action.verdict === 'approval' ? 'orange' : 'teal')}>
              {action.verdict === 'approval'
                ? 'Requires approval'
                : action.verdict === 'auto'
                  ? 'Auto-applied'
                  : 'Draft only'}
            </span>
          </div>
          <p>{(action === a && t.decision?.description) || action.description}</p>
          {action.reasons.map((s) => (
            <small key={s}>
              <ShieldCheck />
              {s}
            </small>
          ))}
        </div>
      ))}
    </div>
  )
  const next = (
    <>
      <button
        className="icon"
        onClick={() => move(-1)}
        disabled={index <= 0}
        aria-label="Previous thread"
      >
        <ChevronLeft />
      </button>
      <button
        className="icon"
        onClick={() => move(1)}
        disabled={index === count - 1}
        aria-label="Next thread"
      >
        <ChevronRight />
      </button>
    </>
  )
  return (
    <div className={'reader-wrap ' + (full ? 'full' : '')}>
      <article className="reader">
        <div className="paper">
          <div className="thread-tools line">
            <StatusTag status={t.status} />
            <Urgency level={r.urgency} />
            <div className="line stepper">
              {!full && (
                <>
                  <button
                    className="icon expand"
                    onClick={() => goThread(e.id)}
                    aria-label="Open full thread"
                    title="Open full thread"
                  >
                    <SquareArrowOutUpRight />
                  </button>
                  <i />
                </>
              )}
              {next}
            </div>
          </div>
          <h1>{e.subject || '(No subject)'}</h1>
          <div className="sender line">
            <Avatar email={e} />
            <div>
              <div>
                <b>{e.sender}</b>
                <span>{e.address}</span>
              </div>
              <small>
                to {e.channel === 'supplier' ? 'suppliers' : 'support'}@wattleandloom.example
              </small>
            </div>
            <time>
              {calendar(e.received_at)}, {clock(e.received_at)}
            </time>
          </div>
          <div className="body original">
            {e.body.split(/\n\s*\n/).map((text, i) => (
              <p key={i}>{text}</p>
            ))}
          </div>
          <div className="brief">
            <div className="line">
              <Sparkles />
              <h3>Agent brief</h3>
              <button className="score" title="See agent steps" onClick={() => showPanel('trace')}>
                <span className="ticks">
                  {Array.from({ length: 10 }, (_, i) => (
                    <i key={i} className={i < Math.round(r.confidence * 10) ? 'lit' : ''} />
                  ))}
                </span>
                {percent(r.confidence)} confidence <ChevronRight />
              </button>
            </div>
            <p>{r.summary}</p>
            {!full ? (
              <FactsList thread={t} compact />
            ) : (
              <div className="line trace">
                <Intent type={r.intent} />
                <button onClick={() => showPanel('trace')}>
                  View {r.steps.length} steps <ArrowUpRight size={15} />
                </button>
              </div>
            )}
          </div>
          <Reply thread={t} show={() => showPanel('sources')} />
          <div className="policies">
            <h3>
              <ListChecks />
              Proposed actions
            </h3>
            {assessment}
          </div>
          {t.decision && (
            <div className="inset">
              <h3>
                <CircleCheck />
                Review recorded
              </h3>
              {t.decision.reason || 'Approved without a note.'}
            </div>
          )}
          {!full && (
            <details className="inline-audit">
              <summary>
                <History />
                Audit timeline <ChevronsUpDown />
              </summary>
              <Timeline events={events} />
            </details>
          )}
        </div>
        <div className="reviewbar">
          <button
            className="action-info"
            onClick={() => showPanel('actions')}
            title="View policy verdict"
          >
            <span>
              <ShieldCheck />
            </span>
            <span>
              <b>
                {readable(a.kind)} <ChevronRight />
              </b>
              <small>
                {t.decision
                  ? t.status === 'rejected'
                    ? 'Rejected by reviewer'
                    : 'Approved by reviewer'
                  : waiting
                    ? a.description
                    : a.reasons[0] || readable(a.verdict)}
              </small>
            </span>
          </button>
          {waiting ? (
            <DecisionButtons readOnly={readOnly} thread={t} review={review} />
          ) : (
            <StatusTag status={t.status} />
          )}
        </div>
      </article>
      {full && <Context t={t} events={events} />}
      {panel && (
        <Modal
          title={
            panel === 'sources'
              ? 'Knowledge sources'
              : panel === 'trace'
                ? 'Agent steps'
                : 'Proposed actions'
          }
          close={() => showPanel(null)}
        >
          {panel === 'sources' ? (
            <Sources sources={r.sources} />
          ) : panel === 'actions' ? (
            assessment
          ) : (
            <>
              <div className="line">
                <Intent type={r.intent} />
                {r.model} · {r.prompt_version}
              </div>
              {r.steps.map((step, i) => (
                <div className="trace-row" key={i}>
                  <FileText />
                  <div>
                    <b>{step.name}</b>
                    <p>{step.detail}</p>
                  </div>
                </div>
              ))}
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
