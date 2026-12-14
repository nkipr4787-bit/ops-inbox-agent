import { useState, useEffect, useRef } from 'react'
import {
  Search,
  SlidersHorizontal,
  X,
  Check,
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
} from 'lucide-react'
import {
  channels,
  blank,
  calendar,
  clock,
  dayKey,
  readable,
  statusNames,
  queues,
  type Filters,
} from '@/lib/inbox'
import type { Thread } from '@/lib/types'
import { Avatar, Intent, Modal, StatusTag, Urgency } from './ui'

type Props = {
  threads: Thread[]
  visible: Thread[]
  id?: string
  select: (id: string) => void
  filters: Filters
  change: (filters: Filters) => void
  reverse: boolean
  flip: () => void
}
function FilterForm({
  threads,
  filters,
  change,
  close,
}: Pick<Props, 'threads' | 'filters' | 'change'> & { close: () => void }) {
  const [form, set] = useState(filters)
  return (
    <Modal title="Filter inbox" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          change(form)
          close()
        }}
      >
        <label>
          Status
          <select value={form.status} onChange={(e) => set({ ...form, status: e.target.value })}>
            <option value="">All statuses</option>
            {queues.map((s) => (
              <option key={s} value={s}>
                {statusNames[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Intent
          <select value={form.intent} onChange={(e) => set({ ...form, intent: e.target.value })}>
            <option value="">All intents</option>
            {Array.from(new Set(threads.map((t) => t.result.intent)))
              .sort()
              .map((s) => (
                <option key={s} value={s}>
                  {readable(s)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Urgency
          <select value={form.urgency} onChange={(e) => set({ ...form, urgency: e.target.value })}>
            <option value="">All levels</option>
            {['low', 'normal', 'high', 'critical'].map((s) => (
              <option key={s} value={s}>
                {readable(s)}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              change(blank)
              close()
            }}
          >
            Clear filters
          </button>
          <button className="btn primary">
            <Check />
            Apply filters
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function SearchBox({
  value,
  update,
  hint = 'Search inbox',
  id,
}: {
  value: string
  update: (value: string) => void
  hint?: string
  id?: string
}) {
  return (
    <div className="search">
      <Search />
      <input
        type="text"
        id={id}
        value={value}
        onChange={(e) => update(e.target.value)}
        placeholder={hint}
        aria-label={hint}
      />
      {value ? (
        <button className="icon" aria-label="Clear search" onClick={() => update('')}>
          <X />
        </button>
      ) : (
        <kbd>/</kbd>
      )}
    </div>
  )
}
// Prefer a complete sentence, otherwise end the preview at a word boundary.
function excerpt(body: string) {
  const text = body.replace(/^(Hi[^\n]{0,30}|Hello|Morning accounts),\s*/, '').trim()
  const first = text.split(/(?<=[.!?])\s/, 1)[0]
  if (first.length <= 48) return first
  const end = first.lastIndexOf(' ', 47)
  return end > 0 ? first.slice(0, end).replace(/\s+\([^)]*$/, '') + '…' : first
}

export default function InboxList({
  threads,
  visible,
  id,
  select,
  filters: f,
  change,
  reverse,
  flip,
}: Props) {
  const [filterOpen, toggle] = useState(false)
  const list = useRef<HTMLElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [id, reverse])
  const current = dayKey(threads[0].email.received_at)
  const extra = f.status || f.urgency || f.intent
  return (
    <section ref={list} className="mailbox" aria-label="Threads">
      <div className="list-tools">
        <div className="line">
          <SearchBox id="search" value={f.search} update={(search) => change({ ...f, search })} />
          <button
            className={'square icon ' + (extra ? 'selected' : '')}
            aria-label="Filter inbox"
            title="Filter inbox"
            onClick={() => toggle(true)}
          >
            <SlidersHorizontal />
          </button>
        </div>
        <div className="tabs">
          {channels.map(([c, title]) => (
            <button onClick={() => change({ ...f, channel: c })} key={c} aria-pressed={f.channel === c}>
              {title}
            </button>
          ))}
          <button
            className="icon"
            onClick={flip}
            title={reverse ? 'Newest first' : 'Oldest first'}
            aria-label="Reverse sort"
          >
            {reverse ? <ArrowUpWideNarrow /> : <ArrowDownWideNarrow />}
          </button>
        </div>
        {extra && (
          <button
            className="clear"
            onClick={() => change({ ...blank, search: f.search, channel: f.channel })}
          >
            {visible.length} matches · Clear filters <X size={13} />
          </button>
        )}
      </div>
      <div className="mail-scroll" key={JSON.stringify([f, reverse])}>
        {visible.map(({ email: e, result: r, status }) => (
          <button
            className="mail-item"
            key={e.id}
            aria-current={id === e.id}
            onClick={() => select(e.id)}
          >
            <Avatar email={e} />
            <span className="preview">
              <span className="line spread">
                <b>{e.sender}</b>
                <time>
                  {dayKey(e.received_at) === current ? clock(e.received_at) : calendar(e.received_at)}
                </time>
              </span>
              <span className="subject truncate">{e.subject || '(No subject)'}</span>
              <span className="excerpt truncate">{excerpt(e.body)}</span>
              <span className="badges line">
                <Intent type={r.intent} />
                <Urgency level={r.urgency} />
                <StatusTag status={status} compact />
              </span>
            </span>
          </button>
        ))}
        {!visible.length && (
          <div className="empty">
            No matching messages
            <button className="btn" onClick={() => change(blank)}>
              Clear all filters
            </button>
          </div>
        )}
      </div>
      {filterOpen && (
        <FilterForm threads={threads} change={change} filters={f} close={() => toggle(false)} />
      )}
    </section>
  )
}
