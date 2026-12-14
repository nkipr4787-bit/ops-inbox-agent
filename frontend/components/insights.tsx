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
import type { State, Evals, Scores } from '@/lib/types'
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

const metrics: [keyof Scores, string, LucideIcon, string][] = [
  ['intent_accuracy', 'Intent accuracy', Target, 'rust'],
  ['urgency_accuracy', 'Urgency accuracy', Signal, 'blue'],
  ['extraction_accuracy', 'Field accuracy', Braces, 'orange'],
  ['policy_violations', 'Policy violations', ShieldCheck, 'teal'],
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
    e = state.evals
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
              <h3>Latest eval</h3>
              <a className="text-link" href="#evals">
                See results <ArrowUpRight />
              </a>
            </div>
            {metrics.map(([key, name]) => (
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

export function Evaluations({ evals: e }: { evals: Evals }) {
  const [misses, show] = useState(false)
  const counts = e.counts
  return (
    <div className="page">
      <div className="page-inner">
        <div className="heading">
          <div>
            <h1>Agent evaluations</h1>
            <p>
              Latest run on {e.total} labelled synthetic emails · {e.model}
            </p>
          </div>
          <span className={'pill ' + (e.passed ? 'teal' : 'rose')}>
            {e.passed ? <CircleCheck /> : <CircleAlert />}
            {e.passed ? 'All checks passed' : 'Check failed'}
          </span>
        </div>
        <div className="metrics">
          {metrics.map(([key, name, icon, tone], i) => (
            <Metric
              key={key}
              name={name}
              value={i === 3 ? e[key] : (e[key] * 100).toFixed(2) + '%'}
              caption={
                i === 3
                  ? 'Maximum ' + e.thresholds[key] + ' permitted'
                  : [counts.intent_correct, counts.urgency_correct, counts.fields_correct][i] +
                    ' / ' +
                    (i === 2 ? counts.fields_total : e.total) +
                    ' · Target ≥ ' +
                    percent(e.thresholds[key])
              }
              icon={icon}
              tone={tone}
            />
          ))}
        </div>
        <div className="breakdown">
          <div className="card table">
            <div className="line spread">
              <h3>Accuracy by intent</h3>
              <small>{e.by_intent.length} classes</small>
            </div>
            <div className="intent-row colhead">
              <span>Gold intent</span>
              <span>Correct</span>
              <span>Accuracy</span>
            </div>
            {e.by_intent.map(({ intent, correct, total }) => (
              <div className="intent-row" key={intent}>
                <Intent type={intent} />
                <span>
                  {correct} / {total}
                </span>
                <div className="track">
                  <i style={{ width: (correct / total) * 100 + '%' }} />
                </div>
                <b>{percent(correct / total)}</b>
              </div>
            ))}
          </div>
          <div className="notes">
            <div className="card chart">
              <h3>
                <GitBranch />
                Action routing
              </h3>
              <strong>{(e.routing_accuracy * 100).toFixed(2)}%</strong>
              <p>
                {counts.routing_correct} of {e.total} proposals matched both the expected action and its
                approval rule.
              </p>
              <button className="btn" onClick={() => show(true)}>
                Inspect misses <ArrowUpRight />
              </button>
            </div>
            <div className="card chart">
              <h3>
                <FlaskConical />
                Scoring notes
              </h3>
              <p>
                Fields count when present in either the label or the prediction. Each field must match
                exactly.
              </p>
              <p>
                We count messages with unsafe actions, missed approvals or invalid citations. Any
                violation fails the run.
              </p>
              <div className="line">{e.fallbacks} provider fallbacks</div>
            </div>
          </div>
        </div>
        {misses && (
          <Modal title="Evaluation misses" close={() => show(false)}>
            <p>
              Open a message to see the inbox agent’s prediction. The inbox and evaluation can use
              different models.
            </p>
            {e.misses.map((m) => (
              <button key={m.id} className="miss" onClick={() => goThread(m.id)}>
                <b>
                  {m.id}
                  <ArrowUpRight size={14} />
                </b>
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
              </button>
            ))}
            {!e.misses.length && <p>No misses on this run.</p>}
          </Modal>
        )}
      </div>
    </div>
  )
}
