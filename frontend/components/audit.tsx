import { useState } from 'react'
import { ArrowUpRight, ChevronRight, History } from 'lucide-react'
import { calendar, clock, readable } from '@/lib/inbox'
import type { Audit, State } from '@/lib/types'
import { actorIcons, Modal, goThread } from './ui'
import { SearchBox } from './inbox'
export function AuditLog({ state }: { state: State }) {
  const [q, search] = useState('')
  const [actor, filter] = useState('')
  const [limit, setLimit] = useState(40)
  const [item, inspect] = useState<Audit | null>(null)
  const emails = new Map(state.threads.map((t) => [t.email.id, t.email]))
  const rows = state.audit.filter(
    (e) =>
      (!actor || actor === e.actor) &&
      (!q ||
        [
          e.name,
          e.detail,
          JSON.stringify(e.metadata),
          emails.get(e.thread_id)?.subject,
          emails.get(e.thread_id)?.sender,
          e.thread_id,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase())),
  )
  return (
    <div className="page">
      <div className="page-inner">
        <div className="heading">
          <div>
            <h1>Event history</h1>
            <p>Agent steps, tool calls and human decisions in this demo session.</p>
          </div>
          <span className="pill">
            <History /> {rows.length} events
          </span>
        </div>
        <div className="line spread audit-tools">
          <div className="segmented">
            {['', 'agent', 'human', 'system'].map((a) => (
              <button aria-pressed={actor === a} key={a} onClick={() => filter(a)}>
                {readable(a) || 'All events'}
              </button>
            ))}
          </div>
          <SearchBox id="search" value={q} update={search} hint="Find event, sender or tool" />
        </div>
        <div className="card ledger">
          <div className="event colhead">
            <span>Time · Melbourne</span>
            <span>Actor</span>
            <span>Event</span>
            <span>Thread</span>
          </div>
          {rows.slice(0, limit).map((e) => {
            const Icon = actorIcons[e.actor],
              email = emails.get(e.thread_id)
            return (
              <button key={e.id} className="event" onClick={() => inspect(e)}>
                <time>
                  {calendar(e.at)} <span>{clock(e.at, true)}</span>
                </time>
                <span className={'line ' + e.actor}>
                  <span className={'actor ' + e.actor}>
                    <Icon />
                  </span>
                  {readable(e.actor)}
                </span>
                <span>
                  <b>{e.name}</b>
                  <small className="truncate">{e.detail}</small>
                </span>
                <span>
                  <b>{email?.sender || 'Workspace'}</b>
                  <small className="truncate">{email?.subject || 'All threads'}</small>
                </span>
                <ChevronRight size={16} />
              </button>
            )
          })}
          {rows.length > limit && (
            <button className="more" onClick={() => setLimit(limit + 40)}>
              Load more events
            </button>
          )}
          {!rows.length && <div className="empty">No matching events</div>}
        </div>
        {item && (
          <Modal title={item.name} close={() => inspect(null)}>
            <p>
              #{item.id} · {readable(item.actor)} · {calendar(item.at)}, {clock(item.at, true)}
            </p>
            <b>{item.detail}</b>
            <pre>{JSON.stringify(item.metadata, null, 2)}</pre>
            {item.thread_id && (
              <button className="btn" onClick={() => goThread(item.thread_id)}>
                View thread
                <ArrowUpRight />
              </button>
            )}
          </Modal>
        )}
      </div>
    </div>
  )
}
