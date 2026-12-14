import {
  CalendarDays,
  ArrowUpRight,
  Send,
  ChartNoAxesCombined,
  ShieldCheck,
  Clock3,
  ArrowUpRightFromSquare,
  Target,
  Braces,
  CircleCheck,
  CircleAlert,
  FlaskConical,
  Signal,
  GitBranch,
} from 'lucide-react'
import { useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { State, Evals, EvalSet, Scores } from '@/lib/types'
import { calendar, percent, primary, readable, statusNames } from '@/lib/inbox'
import { summarise } from '@/lib/stats'
import { Intent, Modal, goThread } from './ui'

function Metric({
  name,
  value,
  caption,
  icon: Icon,
  tone,
}: {
  name: string
  value: string | number
  caption: string
  icon: LucideIcon
  tone: string
}) {
  return (
    <div className="card metric">
      <div className="line">
        <span className={'metric-icon ' + tone}>
          <Icon />
        </span>
        {name}
      </div>
      <strong>{value}</strong>
      <small>{caption}</small>
    </div>
  )
}

const metrics: [keyof Scores, string, LucideIcon, string, keyof EvalSet['counts'] | null][] = [
  ['intent_accuracy', 'Intent accuracy', Target, 'rust', 'intent_correct'],
  ['urgency_accuracy', 'Urgency accuracy', Signal, 'blue', 'urgency_correct'],
  ['extraction_accuracy', 'Field accuracy', Braces, 'orange', 'fields_correct'],
  ['routing_accuracy', 'Action routing', GitBranch, 'slate', 'routing_correct'],
  ['policy_violations', 'Policy violations', ShieldCheck, 'teal', null],
]
function Volume({ volume }: { volume: ReturnType<typeof summarise>['volume'] }) {
  const max = Math.max(...volume.map(([, v]) => v.ops + v.supplier + v.customer))
  const step = Math.ceil(max / 4)
  const labels = [
    ['customer', 'Customers'],
    ['supplier', 'Suppliers'],
    ['ops', 'Ops'],
  ] as const
  return (
    <div className="card chart volume">
      <div className="line spread">
        <h3>Volume by day</h3>
        <div className="legend line">
          {labels.map(([channel, name]) => (
            <span key={channel}>
              <i className={'dot ' + channel} />
              {name}
            </span>
          ))}
        </div>
      </div>
      <div className="plot">
        {[4, 3, 2, 1, 0].map((n) => (
          <div key={n} className="gridline" style={{ bottom: n * 25 + '%' }}>
            {n * step}
          </div>
        ))}
        {volume.map(([k, v]) => (
          <div
            className="column"
            key={k}
            tabIndex={0}
            role="img"
            aria-label={
              calendar(k) + ' · ' + labels.map(([key, name]) => v[key] + ' ' + name).join(', ')
            }
          >
            {labels.map(([key]) =>
              v[key] > 0 ? (
                <i key={key} className={key} style={{ height: (100 * v[key]) / (step * 4) + '%' }} />
              ) : null,
            )}
            <span>{calendar(k)}</span>
            <div className="hint">
              {labels.map(([c, name]) => (
                <div key={c}>
                  {name} · {v[c]}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
function Distribution({ s }: { s: ReturnType<typeof summarise> }) {
  const rows = s.distribution.filter((d) => d.value).sort((a, b) => b.value - a.value)
  return (
    <div className="card chart">
      <h3>Thread outcomes</h3>
      <div className="split">
        <div className="ring">
          <svg viewBox="0 0 120 120" role="img" aria-label="Threads by status">
            {rows.map(({ key, value }, index) => {
              const offset = rows.slice(0, index).reduce((n, r) => n + r.value, 0)
              return (
                <circle
                  key={key}
                  cx="60"
                  cy="60"
                  r="50"
                  strokeWidth="13"
                  fill="none"
                  pathLength="100"
                  className={key}
                  stroke="var(--state)"
                  strokeDasharray={Math.max(0.1, (value / s.total) * 100 - 0.55) + ' 100'}
                  strokeDashoffset={(-offset / s.total) * 100}
                >
                  <title>
                    {statusNames[key]} · {value}
                  </title>
                </circle>
              )
            })}
          </svg>
          <div>
            <strong>{s.total}</strong>
            <small>Threads</small>
          </div>
        </div>
        <div className="key">
          {rows.map((row) => (
            <div key={row.key}>
              <i className={'dot ' + row.key} />
              {statusNames[row.key]} <b>{row.value}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Analytics({ state }: { state: State }) {
  const [intentFilter, inspect] = useState('')
  const s = summarise(state.threads),
    e = state.evals.development
  return (
    <div className="page">
      <div className="page-inner">
        <div className="heading">
          <div>
            <h1>Inbox performance</h1>
            <p>
              {s.total} demo threads across {s.volume.length} active days. Resolved threads include
              automatic actions and approvals.
            </p>
          </div>
          <span className="pill">
            <CalendarDays />
            {calendar(s.volume[0][0])} – {calendar(s.volume.at(-1)![0])}{' '}
            {s.volume.at(-1)![0].slice(0, 4)}
          </span>
        </div>
        <div className="metrics">
          <Metric
            name="Drafts ready"
            value={s.ready}
            caption={
              state.read_only
                ? 'One-click send disabled in read-only mode'
                : 'For one-click send · simulated'
            }
            icon={Send}
            tone="blue"
          />
          <Metric
            name="Resolution rate"
            value={percent(s.rate)}
            caption={s.count('auto_resolved') + ' automatic + ' + s.count('approved') + ' approved'}
            icon={ChartNoAxesCombined}
            tone="teal"
          />
          <Metric
            name="Escalated"
            value={s.count('escalated')}
            caption={percent(s.count('escalated') / s.total) + ' of all threads'}
            icon={ArrowUpRightFromSquare}
            tone="rose"
          />
          <Metric
            name="Estimated time saved"
            value={s.minutes + ' min'}
            caption="5 min per auto-resolution"
            icon={Clock3}
            tone="orange"
          />
        </div>
        <div className="charts">
          <Volume volume={s.volume} />
          <Distribution s={s} />
        </div>
        <div className="charts">
          <div className="card chart">
            <div className="line spread">
              <h3>Escalations by intent</h3>
              <small>{s.count('escalated')} open</small>
            </div>
            {s.escalations.map(([intent, n]) => (
              <button
                key={intent}
                className="intent-row"
                onClick={() => inspect(intent)}
                title="Inspect escalation reasons"
              >
                <Intent type={intent} />
                <div className="track">
                  <i style={{ width: (n / s.escalations[0][1]) * 100 + '%' }} />
                </div>
                <b>{n}</b>
                <ArrowUpRight />
              </button>
            ))}
            {intentFilter && (
              <Modal title={readable(intentFilter) + ' escalations'} close={() => inspect('')}>
                {state.threads
                  .filter((t) => t.status === 'escalated' && t.result.intent === intentFilter)
                  .map((t) => (
                    <button key={t.email.id} className="miss" onClick={() => goThread(t.email.id)}>
                      <b>
                        {t.email.subject} <ArrowUpRight />
                      </b>
                      <small>{primary(t).reasons.join(' ')}</small>
                    </button>
                  ))}
              </Modal>
            )}
            {!s.escalations.length && <p>All escalations have been reviewed.</p>}
          </div>
          <div className="card chart">
            <div className="line spread">
              <h3 title="Development set">Latest eval</h3>
              <a className="text-link" href="#evals">
                See results <ArrowUpRight />
              </a>
            </div>
            {metrics
              .filter(([key]) => key !== 'routing_accuracy')
              .map(([key, name]) => (
                <div className="eval-line" key={key}>
                  {name}
                  <b>{key === 'policy_violations' ? e[key] : percent(e[key])}</b>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  )
}

const sets = [
  ['development', 'Development'],
  ['holdout', 'Held-out'],
] as const
type SetKey = (typeof sets)[number][0]

function Score({ metric, report }: { metric: (typeof metrics)[number]; report: EvalSet }) {
  const [key, , , , count] = metric
  const score = report[key]
  const gate = report.thresholds[key]
  const violations = key === 'policy_violations'
  const total = key === 'extraction_accuracy' ? report.counts.fields_total : report.total
  return (
    <td>
      <div className="set-score">
        <strong>{violations ? score : (score * 100).toFixed(2) + '%'}</strong>
        <small>{count ? report.counts[count] + ' / ' + total : 'of ' + total + ' emails'}</small>
        {gate !== undefined && (
          <span className={'tag ' + ((violations ? score <= gate : score >= gate) ? 'teal' : 'rose')}>
            Gate {violations ? '≤ ' + gate : '≥ ' + percent(gate)}
          </span>
        )}
      </div>
    </td>
  )
}

function AccuracyByIntent({ evals }: { evals: Evals }) {
  const intents = new Set(sets.flatMap(([key]) => evals[key].by_intent.map((row) => row.intent)))
  return (
    <div className="card table">
      <table aria-label="Accuracy by intent">
        <thead>
          <tr>
            <th scope="col">Accuracy by intent</th>
            {sets.map(([key, label]) => (
              <th key={key} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...intents].map((intent) => (
            <tr key={intent}>
              <th scope="row">
                <Intent type={intent} />
              </th>
              {sets.map(([key]) => {
                const row = evals[key].by_intent.find((r) => r.intent === intent)
                if (!row) return <td key={key}>—</td>
                const rate = row.correct / row.total
                return (
                  <td key={key}>
                    <div className="intent-score">
                      <span>
                        {row.correct} / {row.total}
                      </span>
                      <div className="track">
                        <i style={{ width: rate * 100 + '%' }} />
                      </div>
                      <b>{percent(rate)}</b>
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Misses({ report, inbox, close }: { report: EvalSet; inbox: boolean; close: () => void }) {
  return (
    <Modal title={inbox ? 'Development set misses' : 'Held-out set misses'} close={close}>
      <p>
        {inbox
          ? 'Open a message to see the inbox prediction. The inbox and evaluation can use different models.'
          : 'Held-out emails are separate from the demo inbox. Each entry shows what the agent missed.'}
      </p>
      {report.misses.map((m) => (
        <div key={m.id} className="miss">
          {inbox ? (
            <button className="text-link" onClick={() => goThread(m.id)}>
              {m.id} <ArrowUpRight />
            </button>
          ) : (
            <b>{m.id}</b>
          )}
          {m.intent && (
            <small>
              Intent · expected {readable(m.intent.expected)}, got {readable(m.intent.actual)}
            </small>
          )}
          {m.urgency && (
            <small>
              Urgency · expected {m.urgency.expected}, got {m.urgency.actual}
            </small>
          )}
          {m.fields && <small>Fields · {m.fields.join(', ')}</small>}
          {m.routing && (
            <small>
              Expected {m.routing.expected.join(' · ')}. Got {m.routing.actual.flat().join(' · ')}
            </small>
          )}
          {m.policy && <small>{m.policy.join(', ')}</small>}
        </div>
      ))}
      {!report.misses.length && <p>No misses on this run.</p>}
    </Modal>
  )
}

export function Evaluations({ evals: e }: { evals: Evals }) {
  const [misses, show] = useState<SetKey | null>(null)
  return (
    <div className="page">
      <div className="page-inner">
        <div className="heading">
          <div>
            <h1>Agent evaluations</h1>
            <p>
              Both sets are synthetic. We tuned the local rules on the development emails and wrote
              the held-out emails afterwards.
            </p>
          </div>
          <span className={'pill ' + (e.passed ? 'teal' : 'rose')}>
            {e.passed ? <CircleCheck /> : <CircleAlert />}
            {e.passed ? 'All checks passed' : 'Check failed'}
          </span>
        </div>
        <div className="card table">
          <table className="scorecard" aria-label="Evaluation results">
            <thead>
              <tr>
                <th scope="col">Metric</th>
                {sets.map(([key, label]) => (
                  <th scope="col" key={key}>
                    <div className="line spread">
                      <span>
                        {label} set ({e[key].total})
                      </span>
                      <button
                        className="text-link"
                        aria-label={'Inspect ' + label.toLowerCase() + ' misses'}
                        onClick={() => show(key)}
                      >
                        Inspect misses <ArrowUpRight />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map((metric) => {
                const [name, label, Icon, tone] = metric
                return (
                  <tr key={name}>
                    <th scope="row">
                      <span className="line">
                        <span className={'metric-icon ' + tone}>
                          <Icon />
                        </span>
                        {label}
                      </span>
                    </th>
                    {sets.map(([key]) => (
                      <Score key={key} metric={metric} report={e[key]} />
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="breakdown">
          <AccuracyByIntent evals={e} />
          <div className="notes">
            <div className="card chart">
              <h3>
                <ShieldCheck /> Run checks
              </h3>
              <p>
                Both sets require zero policy violations. Only the development set has accuracy targets
                and requires zero provider fallbacks.
              </p>
              <small>Model · {e.model}</small>
              <small>
                Fallbacks · {e.development.fallbacks} development · {e.holdout.fallbacks} held-out
              </small>
            </div>
            <div className="card chart">
              <h3>
                <FlaskConical /> Scoring notes
              </h3>
              <p>Fields must match exactly when present in either the label or the prediction.</p>
              <p>Routing checks both the proposed action and its approval rule.</p>
              <p>Policy checks cover approvals, automatic actions, citations and prompt injection.</p>
            </div>
          </div>
        </div>
        {misses && (
          <Misses report={e[misses]} inbox={misses === 'development'} close={() => show(null)} />
        )}
      </div>
    </div>
  )
}
