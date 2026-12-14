import {
  ChartNoAxesCombined,
  ClipboardCheck,
  FlaskConical,
  Inbox,
  ScrollText,
  ChevronDown,
  Cpu,
  Check,
  X,
  Leaf,
  ArrowUpRight,
  Activity,
} from 'lucide-react'
import { queues, statusNames, pending, percent } from '@/lib/inbox'
import type { Page, State, Status } from '@/lib/types'
import { useState } from 'react'
import { Modal } from './ui'

const nav = [
  ['inbox', Inbox, 'Inbox'],
  ['approvals', ClipboardCheck, 'Approvals'],
  ['analytics', ChartNoAxesCombined, 'Analytics'],
  ['evals', FlaskConical, 'Evals'],
  ['audit', ScrollText, 'Audit log'],
] as const
type SidebarProps = {
  state: State
  page: Page
  selected: string
  close: () => void
  view: (s: Status | '') => void
  open: boolean
  bundled: boolean
}
export function Sidebar({ state, page, selected, close, view, open, bundled }: SidebarProps) {
  const [info, setInfo] = useState(false)
  const model = state.threads[0].result
  const threads = state.threads
  const queueSize = threads.filter(pending).length
  const fallback = model.steps.some((step) => step.metadata.fallback)
  const active = page === 'thread' ? 'inbox' : page
  return (
    <>
      {open && <button aria-label="Dismiss menu" className="screen" onClick={close} />}
      <aside className={'sidebar ' + (open ? 'open' : '')}>
        <div className="brand">
          <span className="mark" aria-hidden />
          Ops Inbox
          <button aria-label="Close menu" className="icon mobile" onClick={close}>
            <X />
          </button>
        </div>
        <button className="workspace" onClick={() => setInfo(true)}>
          <span className="plant">
            <Leaf />
          </span>
          <span>Wattle &amp; Loom</span>
          <ChevronDown size={15} />
        </button>
        <nav aria-label="Main">
          <div className="sectionname">Workspace</div>
          {nav.map(([link, Icon, label]) => (
            <a
              key={link}
              href={'#' + link}
              onClick={() => {
                close()
                if (link === 'inbox') view('')
              }}
              aria-current={active === link ? 'page' : undefined}
              className={active === link ? 'active' : ''}
            >
              <Icon />
              {label}
              {link === 'inbox' ? (
                <span>{threads.length}</span>
              ) : link === 'approvals' ? (
                <span>{queueSize}</span>
              ) : null}
            </a>
          ))}
        </nav>
        <nav aria-label="Status">
          <div className="sectionname">By status</div>
          {queues.map((status) => (
            <button
              key={status}
              aria-pressed={selected === status && page === 'inbox'}
              className={selected === status && page === 'inbox' ? 'chosen' : ''}
              onClick={() => {
                view(selected === status && page === 'inbox' ? '' : status)
                close()
              }}
            >
              <i className={'dot ' + status} />
              {statusNames[status]}
              <span>{threads.filter((t) => t.status === status).length}</span>
            </button>
          ))}
        </nav>
        <button className="agent-state" onClick={() => setInfo(true)}>
          <span className="health-title line">
            <Activity />
            Agent health
            <ArrowUpRight />
          </span>
          <span>
            Model <b>{model.model}</b>
          </span>
          <span>
            Prompt <b>{model.prompt_version}</b>
          </span>
          <span title="Intent accuracy on the development set">
            Last eval · intent{' '}
            <b className={state.evals.passed ? 'pass' : 'fail'}>
              {percent(state.evals.development.intent_accuracy)}
            </b>
          </span>
          <span>
            Review queue <b>{queueSize} open</b>
          </span>
        </button>
        <div className="profile">
          <span className="avatar citron">NG</span>
          <div>
            Nina Grove<small>Senior reviewer</small>
          </div>
        </div>
      </aside>
      {info && (
        <Modal title="Wattle & Loom" close={() => setInfo(false)}>
          <p>
            This Melbourne homewares store, its contacts and all messages in the sample inbox are
            fictional. You’re reviewing simulated actions. No emails or payments leave this demo.
          </p>
          <div className="inset">
            <div className="line">
              <Cpu /> {fallback ? 'Local fallback' : model.provider} · {model.model} <Check />
            </div>
            <p>Prompt {model.prompt_version} · Melbourne time</p>
            <p>
              Last eval · {state.evals.model} · {state.evals.passed ? 'Passed' : 'Failed'}
            </p>
            <p>
              Intent accuracy · {percent(state.evals.development.intent_accuracy)} on the development set
              and {percent(state.evals.holdout.intent_accuracy)} on the held-out set.
            </p>
            {bundled
              ? 'You’re exploring the bundled snapshot. Decisions last until you reload.'
              : state.read_only
                ? 'Read-only workspace'
                : 'Reviews are saved to this shared workspace.'}
          </div>
        </Modal>
      )}
    </>
  )
}
