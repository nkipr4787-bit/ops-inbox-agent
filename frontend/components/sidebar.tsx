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
} from 'lucide-react'
import { queues, statusNames, pending } from '@/lib/inbox'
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
function Landscape() {
  return (
    <svg
      className="landscape"
      width="224"
      height="148"
      preserveAspectRatio="none"
      viewBox="0 0 224 148"
      fill="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="dawn" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#af98ff" />
          <stop offset="1" stopColor="#e9e3ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx="159" cy="65" r="37" fill="url(#dawn)" />
      <path d="M0 76Q44 86 88 66T184 62Q201 67 224 57V148H0Z" fill="#e8e3fc" />
      <path d="M0 60C67 60 72 100 153 81S196 60 224 63V148H0Z" fill="#ddd6fc" />
      <path d="M0 76C79 64 105 139 224 70V148H0Z" fill="#cabeff" />
      {Array.from({ length: 20 }, (_, i) => (
        <path
          key={i}
          d={`M-5 ${85 + i * 4}C55 ${55 + i * 4} 135 ${161 + i * 1.7} 235 ${65 + i * 4}`}
          stroke="#faf9ff"
          strokeOpacity=".77"
          strokeWidth=".8"
        />
      ))}
      <path d="M0 96C86 124 113 55 224 101V148H0Z" fill="#bcb0f8" fillOpacity=".8" />
      {Array.from({ length: 18 }, (_, i) => (
        <path
          key={i}
          d={`M-4 ${96 + i * 4.3} C86 ${124 + i * 3} 113 ${55 + i * 3.8} 230 ${103 + i * 4}`}
          stroke="#f6f3ff"
          strokeWidth=".9"
        />
      ))}
      <path
        d="M57 38q5-1 8 4 2-5 7-6M80 26q3 0 5 3 2-4 5-4"
        stroke="#9481dd"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}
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
  return (
    <>
      {open && <button aria-label="Dismiss menu" className="screen" onClick={close} />}
      <aside className={'sidebar ' + (open ? 'open' : '')}>
        <div className="brand">
          <svg viewBox="0 0 36 36" width="33" height="33" fill="none" aria-hidden>
            <rect x="1" y="1" width="34" height="34" fill="#6a48ec" rx="10" />
            <path fill="#cdbfff" d="M6.5 12.5 18 6.5l11.5 6L18 18.5Z" />
            <path fill="white" d="M6.5 15.7 18 21.7l11.5-6v7.7L18 29.5 6.5 23.4Z" />
          </svg>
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
              className={page === link || (page === 'thread' && link === 'inbox') ? 'active' : ''}
            >
              <Icon />
              {label}
              {link === 'inbox' ? (
                <span>{threads.length}</span>
              ) : link === 'approvals' ? (
                <span>{threads.filter(pending).length}</span>
              ) : null}
            </a>
          ))}
        </nav>
        <nav aria-label="Status">
          <div className="sectionname">Status</div>
          {queues.map((status) => (
            <button
              key={status}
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
          <span className="line">
            <i className="online" />
            {bundled ? 'Demo ready' : 'Agent online'}
          </span>
          <small>
            {bundled
              ? 'Browser demo'
              : model.steps.some((step) => step.metadata.fallback)
                ? 'Local fallback'
                : model.provider === 'fake'
                  ? 'Local model'
                  : model.provider}{' '}
            · {model.prompt_version}
          </small>
          <ArrowUpRight />
        </button>
        <Landscape />
        <div className="profile">
          <span className="avatar iris">NG</span>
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
              <Cpu /> {model.provider} · {model.model} <Check />
            </div>
            <p>Prompt {model.prompt_version} · Melbourne time</p>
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
