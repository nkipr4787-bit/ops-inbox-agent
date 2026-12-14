import { useRef, useState, type Ref } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Workflow,
  ShieldBan,
  Send,
  ChevronDown,
  CircleAlert,
  ShieldCheck,
  SquareArrowOutUpRight,
  BookOpen,
  Copy,
  Check,
  X,
  PenLine,
  ListChecks,
  Mail,
  History,
  ScanText,
  ChevronsUpDown,
  CircleCheck,
  Info,
} from 'lucide-react'
import { calendar, clock, fields, pending, percent, primary, readable, readyToSend } from '@/lib/inbox'
import type { Thread, Source, Audit, Decision } from '@/lib/types'
import { Avatar, Intent, Modal, StatusTag, Timeline, Urgency, goThread } from './ui'

const injectionBlocked = (thread: Thread) =>
  thread.result.steps.some(({ metadata }) => metadata.rule === 'prompt_injection')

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
  const handoff = injectionBlocked(thread)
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
      <button
        className="btn primary"
        aria-label={handoff ? 'Approve handoff' : undefined}
        onClick={() => review(thread, 'approve')}
      >
        <Check />
        <span>Approve{handoff && <span> handoff</span>}</span>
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
        <h3>{t.decision && primary(t).verdict === 'draft' ? 'Simulated reply' : 'Draft reply'}</h3>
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
const stepLabels: Record<string, string> = {
  predict: 'Classify',
  validate_facts: 'Extract',
  bm25: 'Retrieve',
  compose: 'Draft',
  policy: 'Policy check',
  route: 'Route',
  screen_input: 'Screen input',
}

function AgentTrace({
  thread,
  events,
  ref,
}: {
  thread: Thread
  events: Audit[]
  ref: Ref<HTMLDetailsElement>
}) {
  const { steps, model, prompt_version } = thread.result
  const timed = steps.every(({ metadata }) => typeof metadata.duration_ms === 'number')
  const journal = events.filter((e) => e.actor === 'agent').sort((a, b) => a.id - b.id)
  return (
    <details className="agent-trace" ref={ref} open>
      <summary>
        <Workflow />
        Agent trace
        <small>
          {model} · {prompt_version}
          {!timed && ' · Demo clock'}
        </small>
        <ChevronDown />
      </summary>
      <ol>
        {steps.map(({ name, detail, metadata }, i) => {
          const duration = metadata.duration_ms
          const flagged = Boolean(metadata.error) || metadata.rule === 'prompt_injection'
          const stamp = journal[i]?.at
          return (
            <li key={i} className={flagged ? 'flagged' : undefined}>
              {flagged ? <CircleAlert /> : <CircleCheck />}
              <b>{stepLabels[String(metadata.tool)] || name}</b>
              <span>{detail}</span>
              <time>
                {typeof duration === 'number'
                  ? (duration < 0.01 ? '<0.01' : duration.toFixed(2)) + ' ms'
                  : stamp && clock(stamp, true)}
              </time>
            </li>
          )
        })}
      </ol>
    </details>
  )
}

function Assessment({ thread: t }: { thread: Thread }) {
  return (
    <div className="assessment">
      <h3>
        <ListChecks />
        Proposed actions
      </h3>
      {t.result.actions.map((action, i) => (
        <div key={i} className={'verdict ' + action.verdict}>
          <b>{readable(action.kind)}</b>
          <p>{(action === primary(t) && t.decision?.description) || action.description}</p>
          <div className="ruling">
            <div className="line">
              <ShieldCheck />
              {action.verdict === 'approval'
                ? t.decision
                  ? 'Required approval'
                  : 'Needs approval'
                : action.verdict === 'auto'
                  ? 'Auto-applied'
                  : 'Draft only'}
            </div>
            {action.reasons.join(' ')}
          </div>
        </div>
      ))}
    </div>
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
      <Assessment thread={t} />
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
  send?: (t: Thread) => Promise<void>
  sending?: boolean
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
  send,
  sending,
}: ThreadProps) {
  const { email: e, result: r } = t
  const [panel, showPanel] = useState<'sources' | 'actions' | null>(null)
  const a = primary(t)
  const waiting = pending(t)
  const blocked = injectionBlocked(t)
  const traceRef = useRef<HTMLDetailsElement>(null)
  const trace = <AgentTrace thread={t} events={events} ref={traceRef} />
  function jumpToTrace() {
    const trace = traceRef.current
    if (!trace) return
    trace.open = true
    trace.querySelector('summary')?.focus({ preventScroll: true })
    trace.scrollIntoView({ block: 'nearest' })
  }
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
    <article className={'reader-wrap ' + (full ? 'full' : '')}>
      <div className="reader">
        <div className="paper">
          <div className="thread-tools line">
            <StatusTag status={t.status} />
            <Urgency level={r.urgency} />
            {full && <Intent type={r.intent} />}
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
              <small>
                {index + 1} of {count}
              </small>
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
          {blocked && (
            <div className="blocked">
              <ShieldBan />
              <div>
                <b>Prompt injection detected</b>
                <p>{r.summary}</p>
              </div>
            </div>
          )}
          {full ? (
            trace
          ) : (
            <div className="brief">
              <div className="line">
                <Workflow />
                <h3>Agent brief</h3>
                <button className="score" title="Jump to agent trace" onClick={jumpToTrace}>
                  <span className="ticks">
                    {Array.from({ length: 10 }, (_, i) => (
                      <i key={i} className={i < Math.round(r.confidence * 10) ? 'lit' : ''} />
                    ))}
                  </span>
                  {percent(r.confidence)} confidence <ChevronDown />
                </button>
              </div>
              {!blocked && <p>{r.summary}</p>}
              <FactsList thread={t} compact />
            </div>
          )}
          <Reply thread={t} show={() => showPanel('sources')} />
          {!full && (
            <>
              {trace}
              <Assessment thread={t} />
            </>
          )}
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
                  : blocked
                    ? 'Only the handoff is up for approval.'
                    : a.reasons[0] || readable(a.verdict)}
              </small>
            </span>
          </button>
          {waiting ? (
            <DecisionButtons readOnly={readOnly} thread={t} review={review} />
          ) : send && readyToSend(t) && !readOnly ? (
            <button className="btn primary" onClick={() => send(t)} disabled={sending}>
              <Send />
              {sending ? 'Recording…' : 'Simulate send'}
            </button>
          ) : (
            <StatusTag status={t.status} />
          )}
        </div>
      </div>
      {full && <Context t={t} events={events} />}
      {panel && (
        <Modal
          title={panel === 'sources' ? 'Knowledge sources' : 'Policy verdict'}
          close={() => showPanel(null)}
        >
          {panel === 'sources' ? <Sources sources={r.sources} /> : <Assessment thread={t} />}
        </Modal>
      )}
    </article>
  )
}
