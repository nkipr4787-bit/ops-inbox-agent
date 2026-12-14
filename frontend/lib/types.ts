export type Page = 'inbox' | 'approvals' | 'analytics' | 'evals' | 'audit' | 'thread'
export type Status =
  'awaiting_approval' | 'escalated' | 'drafted' | 'auto_resolved' | 'approved' | 'rejected'
export type Email = {
  id: string
  sender: string
  address: string
  subject: string
  body: string
  channel: 'customer' | 'supplier' | 'ops'
  received_at: string
}
export type Facts = {
  order_number: string | null
  invoice_number: string | null
  amount: number | null
  currency: string | null
  dates: string[]
  deadline: string | null
  missing_documents: string[]
  skus: string[]
  sentiment: string
}
export type Source = { doc: string; chunk: string; title: string; snippet: string }
export type Action = {
  kind: string
  description: string
  verdict: 'approval' | 'auto' | 'draft'
  reasons: string[]
  params: Record<string, unknown>
}
export type Step = { name: string; detail: string; metadata: Record<string, unknown> }
export type Result = {
  intent: string
  urgency: 'low' | 'normal' | 'high' | 'critical'
  confidence: number
  facts: Facts
  summary: string
  sources: Source[]
  draft: string
  actions: Action[]
  steps: Step[]
  provider: string
  model: string
  prompt_version: string
}
export type Decision = {
  choice: 'approve' | 'edit' | 'reject'
  reason: string
  draft?: string | null
  description?: string | null
}
export type Thread = { email: Email; result: Result; status: Status; decision: Decision | null }
export type Audit = Omit<Step, 'metadata'> & {
  id: number
  thread_id: string
  at: string
  actor: 'agent' | 'human' | 'system'
  metadata: Record<string, unknown>
}
export type Scores = {
  intent_accuracy: number
  urgency_accuracy: number
  extraction_accuracy: number
  routing_accuracy: number
  policy_violations: number
}
export type EvalSet = Scores & {
  total: number
  thresholds: Partial<Scores & { fallbacks: number }>
  passed: boolean
  fallbacks: number
  counts: {
    intent_correct: number
    urgency_correct: number
    fields_correct: number
    fields_total: number
    routing_correct: number
  }
  misses: {
    id: string
    intent?: { expected: string; actual: string }
    urgency?: { expected: string; actual: string }
    fields?: string[]
    routing?: { expected: string[]; actual: string[][] }
    policy?: string[]
  }[]
  by_intent: { intent: string; total: number; correct: number }[]
}
export type Evals = {
  model: string
  provider: string
  prompt_version: string
  development: EvalSet
  holdout: EvalSet
  passed: boolean
}
export type State = {
  run_id: string
  read_only: boolean
  threads: Thread[]
  audit: Audit[]
  evals: Evals
}
