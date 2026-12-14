import { useEffect, useRef } from 'react'
import {
  Package,
  CircleDollarSign,
  CalendarClock,
  Truck,
  FileWarning,
  MessagesSquare,
  ShieldAlert,
  TriangleAlert,
  FileText,
  Check,
  CircleCheck,
  Clock3,
  PenLine,
  ArrowUpRight,
  Ban,
  X,
  Workflow,
  UserRound,
  Settings2,
  Mail,
  ChevronRight,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Audit, Status, Thread } from '@/lib/types'
import { calendar, clock, readable, statusNames } from '@/lib/inbox'

export const statuses: Record<Status, LucideIcon> = {
  awaiting_approval: Clock3,
  approved: Check,
  drafted: PenLine,
  escalated: ArrowUpRight,
  auto_resolved: CircleCheck,
  rejected: Ban,
}
export function StatusTag({ status, compact = false }: { status: Status; compact?: boolean }) {
  const Icon = statuses[status]
  if (compact)
    return (
      <span
        className={'status-icon ' + status}
        role="img"
        aria-label={statusNames[status]}
        title={statusNames[status]}
      >
        <Icon />
      </span>
    )
  return (
    <span className={'tag state ' + status}>
      <Icon />
      {statusNames[status]}
    </span>
  )
}
const intents: Record<string, [LucideIcon, string]> = {
  refund_request: [CircleDollarSign, 'rust'],
  damaged_item: [Package, 'orange'],
  order_status: [Truck, 'blue'],
  supplier_delay: [CalendarClock, 'teal'],
  missing_document: [FileWarning, 'orange'],
  invoice_query: [FileText, 'blue'],
  complaint_escalation: [TriangleAlert, 'rose'],
  general_question: [MessagesSquare, 'teal'],
  spam: [ShieldAlert, 'slate'],
}
export function Intent({ type }: { type: string }) {
  const [Icon, color] = intents[type] || [Mail, 'slate']
  return (
    <span className={'tag intent ' + color}>
      <Icon />
      {readable(type)}
    </span>
  )
}

export function Urgency({ level }: { level: string }) {
  return (
    <span className={'urgency ' + level} title={readable(level) + ' urgency'}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <path
          d="M2 12V9 M6.5 12V5.5 M11 12V2"
          fill="none"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          stroke="currentColor"
        />
      </svg>
      {readable(level)}
    </span>
  )
}
export function Avatar({ email }: { email: Thread['email'] }) {
  const colors = ['pink', 'sky', 'mint', 'honey', 'sand', 'coral', 'ocean']
  const index = Number(email.id.split('-')[1]) || email.sender.length
  return (
    <span className={'avatar ' + colors[(index - 1) % colors.length]} aria-hidden>
      {email.sender
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0])
        .join('')}
    </span>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal">
        <div className="line spread">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export const actorIcons = { agent: Workflow, human: UserRound, system: Settings2 }
export function Timeline({ events }: { events: Audit[] }) {
  return (
    <div className="timeline">
      {events.map((event) => {
        const Icon = actorIcons[event.actor]
        return (
          <details key={event.id}>
            <summary>
              <span className={'actor ' + event.actor}>
                <Icon />
              </span>
              <span>
                <b>{event.name}</b>
                <small>
                  {calendar(event.at)} · {clock(event.at, true)}
                </small>
              </span>
              <ChevronRight className="chevron" />
            </summary>
            <div>
              {event.detail}
              <pre>{JSON.stringify(event.metadata, null, 2)}</pre>
            </div>
          </details>
        )
      })}
    </div>
  )
}
export const goThread = (id: string) => {
  location.hash = 'thread/' + id
}
