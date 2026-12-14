'use client'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Check,
  CircleAlert,
  PanelLeft,
  RotateCcw,
  Send,
  Workflow,
  SquarePen,
  X,
} from 'lucide-react'
import {
  api,
  blank,
  filterThreads,
  getRoute,
  pending,
  request,
  reviewLocally,
  sendLocally,
  type Filters,
} from '@/lib/inbox'
import type { Decision, Email, Page, State, Thread } from '@/lib/types'
import { Sidebar } from '@/components/sidebar'
import InboxList from '@/components/inbox'
import ThreadView from '@/components/thread'
import { Approvals, ReviewModal, type ReviewItem } from '@/components/review'
import { Analytics, Evaluations } from '@/components/insights'
import { AuditLog } from '@/components/audit'
import { Modal, goThread } from '@/components/ui'

const titles: Record<Page, string> = {
  inbox: 'Inbox',
  approvals: 'Approvals',
  thread: 'Thread',
  evals: 'Evals',
  audit: 'Audit log',
  analytics: 'Analytics',
}
const snapshot = () => request('/demo.json')
async function load() {
  if (api) {
    try {
      return { state: await request(api + '/api/state'), bundled: false }
    } catch {
      /* The portable version always starts from its own synthetic dataset. */
    }
  }
  return { state: await snapshot(), bundled: true }
}
function TestEmail({ submit, close }: { submit: (email: Email) => Promise<void>; close: () => void }) {
  const [error, fail] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <Modal
      title="Test an email"
      close={() => {
        if (!busy) close()
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          const f = new FormData(event.currentTarget)
          setBusy(true)
          try {
            await submit({
              id: 'test-' + Date.now(),
              sender: 'Sam Greville',
              address: 'sam@example.test',
              channel: f.get('channel') as Email['channel'],
              subject: String(f.get('subject')),
              body: String(f.get('body')),
              received_at: new Date().toISOString(),
            })
          } catch (err) {
            fail((err as Error).message)
            setBusy(false)
          }
        }}
      >
        <p>
          Try the local agent as Sam Greville, a fictional sender. Use invented details only. This
          message will be stored in the shared demo.
        </p>
        <label>
          Mailbox
          <select name="channel">
            <option value="customer">Customer</option>
            <option value="supplier">Supplier</option>
            <option value="ops">Operations</option>
          </select>
        </label>
        <label>
          Subject
          <input name="subject" required maxLength={500} defaultValue="Where’s my order?" />
        </label>
        <label>
          Message
          <textarea
            name="body"
            required
            rows={6}
            maxLength={20000}
            defaultValue="Hi, could you help me track order WL-10301? I haven't received a shipping update yet."
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button className="btn primary" disabled={busy}>
            <Send />
            {busy ? 'Processing…' : 'Run triage'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export default function App() {
  const [session, setSession] = useState<{ state: State; bundled: boolean }>()
  const [failure, fail] = useState(false)
  const [route, navigate] = useState(getRoute(''))
  const [filters, change] = useState<Filters>(blank),
    [reverse, flip] = useState(false)
  const [collapsed, collapse] = useState(false),
    [mobile, menu] = useState(false)
  const [modal, dialog] = useState<'reset' | 'test' | null>(null)
  const [review, open] = useState<ReviewItem | null>(null)
  const [toast, setToast] = useState<{ message: string; error: boolean }>()
  function notify(message: string, error = false) {
    setToast({ message, error })
  }
  const [resetting, resetBusy] = useState(false)
  const [sending, sendBusy] = useState(false)

  useEffect(() => {
    let active = true
    load()
      .then((data) => {
        if (active) setSession(data)
      })
      .catch(() => fail(true))
    const hash = () => {
      navigate(getRoute(location.hash))
      menu(false)
    }
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') {
        menu(false)
        document.getElementById('search')?.blur()
      }
      if (e.key === '/' && e.target !== document.getElementById('search')) {
        e.preventDefault()
        document.getElementById('search')?.focus()
      }
    }
    const compact = matchMedia('(max-width: 1100px)')
    const closeMenu = () => menu(false)
    compact.addEventListener('change', closeMenu)
    window.addEventListener('hashchange', hash)
    window.addEventListener('keydown', key)
    const timer = setTimeout(hash, 0)
    return () => {
      active = false
      clearTimeout(timer)
      compact.removeEventListener('change', closeMenu)
      window.removeEventListener('hashchange', hash)
      window.removeEventListener('keydown', key)
    }
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(undefined), 3800)
    return () => clearTimeout(timer)
  }, [toast])
  if (!session)
    return (
      <div className="loading" role="status">
        <Workflow />
        {failure ? 'Unable to load the inbox.' : 'Opening inbox…'}
        {!failure && (
          <span className="skeleton" aria-hidden>
            <i />
            <i />
            <i />
          </span>
        )}
        {failure && (
          <button className="btn" onClick={() => location.reload()}>
            Retry
          </button>
        )}
      </div>
    )

  const { page, id } = route
  const { state, bundled } = session
  const { threads, read_only } = state
  const visible = filterThreads(threads, filters)
  if (reverse) visible.reverse()
  const full = page === 'thread'
  const list = full ? threads : visible
  const index = Math.max(
    0,
    list.findIndex((t) => t.email.id === id),
  )
  const selected = list[index]
  const inbox = (id = '') => {
    location.hash = id ? 'inbox/' + id : 'inbox'
  }
  const update = (f: Filters) => {
    change(f)
    inbox()
  }
  const select = (id: string) => {
    if (full || matchMedia('(max-width: 900px)').matches) goThread(id)
    else inbox(id)
  }
  const back = () => {
    if (!visible.some((t) => t.email.id === id)) change(blank)
    inbox(id)
  }
  async function save(d: Decision) {
    const id = review!.thread.email.id
    const updated = bundled
      ? reviewLocally(state, id, d, new Date())
      : await request(api + '/api/threads/' + id + '/decision', { ...d, run_id: state.run_id })
    setSession({ state: updated, bundled })
    open(null)
    notify(
      (d.choice === 'reject' ? 'Rejected' : d.choice === 'edit' ? 'Edited and approved' : 'Approved') +
        ' · Saved to audit log',
    )
  }
  async function send(thread: Thread) {
    sendBusy(true)
    try {
      const id = thread.email.id
      const updated = bundled
        ? sendLocally(state, id, new Date())
        : await request(api + '/api/threads/' + id + '/send', { run_id: state.run_id })
      setSession({ state: updated, bundled })
      notify('Simulated send recorded · No email left the demo')
    } catch (err) {
      notify((err as Error).message, true)
    } finally {
      sendBusy(false)
    }
  }
  async function reset() {
    resetBusy(true)
    try {
      const fresh = bundled ? await snapshot() : await request(api + '/api/reset', {})
      setSession({ state: fresh, bundled })
      update(blank)
      flip(false)
      notify('Demo inbox restored')
    } catch (err) {
      notify((err as Error).message, true)
    } finally {
      dialog(null)
      resetBusy(false)
    }
  }
  async function submit(email: Email) {
    const updated = await request(api + '/api/threads', email)
    setSession({ state: updated, bundled: false })
    dialog(null)
    change(blank)
    flip(false)
    select(email.id)
  }
  const canTest =
    !read_only &&
    !bundled &&
    threads[0].result.provider === 'fake' &&
    !threads[0].result.steps.some((step) => step.metadata.fallback)
  const count =
    page === 'inbox' ? visible.length : page === 'approvals' ? threads.filter(pending).length : null
  return (
    <div className={'app ' + (collapsed ? 'collapsed' : '')}>
      <Sidebar
        state={state}
        page={page}
        selected={filters.status}
        open={mobile}
        close={() => menu(false)}
        bundled={bundled}
        view={(status) => {
          flip(false)
          update({ ...blank, status })
        }}
      />
      <main inert={mobile || sending}>
        <header>
          <button
            className="icon toggle"
            aria-label="Toggle menu"
            onClick={() =>
              matchMedia('(max-width: 1100px)').matches ? menu(true) : collapse(!collapsed)
            }
          >
            <PanelLeft />
          </button>
          <i className="divider" />
          {full && (
            <button className="back" aria-label="Back to inbox" onClick={back}>
              <ArrowLeft /> Inbox
            </button>
          )}
          <div className={'page-title ' + (full ? 'hide-small crumb' : '')}>
            {titles[page]}
            {count !== null && <span>{count}</span>}
          </div>
          <div className="line push">
            <span className="demo" title="Fictional business and messages">
              <i className="dot" />
              {bundled ? 'Browser demo' : read_only ? 'Read-only demo' : 'Demo mode'}
            </span>
            {!read_only && (
              <button
                className="reset"
                onClick={() => dialog('reset')}
                title="Reset demo"
                aria-label="Reset demo"
              >
                <RotateCcw />
                <span>Reset demo</span>
              </button>
            )}
            {canTest && (
              <button className="btn" onClick={() => dialog('test')} aria-label="Test email">
                <SquarePen />
                <span>Test email</span>
              </button>
            )}
          </div>
        </header>
        {bundled && api && (
          <div className="offline">
            API unavailable. Using a local snapshot. Changes last until reload.{' '}
            <button onClick={() => location.reload()}>Reconnect</button>
          </div>
        )}
        {page === 'inbox' || full ? (
          <div className={'inbox ' + (full ? 'focus' : '')}>
            {!full && (
              <InboxList
                threads={threads}
                visible={visible}
                filters={filters}
                change={update}
                select={select}
                id={selected?.email.id}
                reverse={reverse}
                flip={() => flip(!reverse)}
              />
            )}
            {selected ? (
              <ThreadView
                t={selected}
                events={state.audit.filter((e) => e.thread_id === selected.email.id)}
                key={page + selected.email.id}
                full={full}
                move={(offset) => select(list[index + offset].email.id)}
                index={index}
                count={list.length}
                readOnly={read_only}
                send={send}
                sending={sending}
                review={(thread, choice) => open({ thread, choice })}
              />
            ) : (
              <div className="empty no-selection">Select a thread to review</div>
            )}
          </div>
        ) : page === 'approvals' ? (
          <Approvals state={state} review={(thread, choice) => open({ thread, choice })} />
        ) : page === 'evals' ? (
          <Evaluations evals={state.evals} />
        ) : page === 'analytics' ? (
          <Analytics state={state} />
        ) : (
          <AuditLog state={state} />
        )}
      </main>
      {modal === 'reset' && (
        <Modal title="Reset demo?" close={() => dialog(null)}>
          <p>
            Restore the original messages and reviews.{' '}
            {bundled
              ? 'This clears decisions in this tab.'
              : 'This starts a fresh session for everyone in this workspace. Earlier events remain in the database.'}
          </p>
          <div className="actions">
            <button className="btn" onClick={() => dialog(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={reset} disabled={resetting}>
              Reset inbox
            </button>
          </div>
        </Modal>
      )}
      {modal === 'test' && <TestEmail submit={submit} close={() => dialog(null)} />}
      {review && <ReviewModal {...review} close={() => open(null)} save={save} />}
      {toast && (
        <div role={toast.error ? 'alert' : 'status'} className="toast">
          {toast.error ? <CircleAlert /> : <Check />}
          {toast.message}
          <button onClick={() => setToast(undefined)} aria-label="Dismiss">
            <X />
          </button>
        </div>
      )}
    </div>
  )
}
