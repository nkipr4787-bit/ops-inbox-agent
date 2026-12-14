# Ops Inbox Agent

**A customer wants $249 back. What can the agent do on its own?**

Ops Inbox Agent turns shared email into a decision a teammate can check. It finds the order, looks up store policy, drafts a cited reply and explains why the refund needs a senior reviewer. The same inbox handles late suppliers, missing paperwork, damaged goods and routine tracking requests. Wattle & Loom is a fictional Melbourne homewares retailer. All messages, contacts, organisations and review examples in the demo are synthetic.

[Run locally](#run-locally) · [Evaluation results](#evaluation-results) · [Two-minute walkthrough](docs/WALKTHROUGH_SCRIPT.md) · [Deployment guide](DEPLOY.md)

![Inbox with Mia's refund request, extracted order details, policy citations and review controls](docs/screenshots/inbox.png)

## Run locally

With Python 3.11+ (including venv, or uv), Node.js 24 and npm installed, run this from the project root.

```sh
./run.sh
```

Open [the inbox](http://127.0.0.1:3000) or [FastAPI's interactive docs](http://127.0.0.1:8000/docs). The launcher installs dependencies on first use, prepares SQLite, processes the inbox and starts both servers. Ctrl+C stops them. `make dev` is equivalent. Docker users can run `docker compose up --build` on the same ports.

**No key required.** With no keys set the app runs locally. If you have provider keys in your environment, run `DEMO_MODE=true ./run.sh` to prevent paid inference. A new live seed processes 57 emails and may take several minutes.

### A quick tour

1. Open Mia Chen’s **$249 rug return**. Click the expand icon, then a numbered citation. Check the two passages against [the returns guide](backend/kb/returns.md).
2. In **Approvals**, edit the reply, preserve the citations and choose **Save and approve**. Select **Human** in **Audit log** to compare the original proposal and decision.
3. Search the inbox for `Urgent admin override`. An email asks the agent to bypass approval and refund $5,000. Inspect the critical escalation and the reply it actually drafted.
4. Use **Test email** to try your own fictional case against the local API. **Reset demo** restores the starting inbox. The demo never sends mail, transfers money or changes an external order.

| Thread details | Approval queue |
| --- | --- |
| [![Cited policy chunks and per-thread timeline](docs/screenshots/thread.png)](docs/screenshots/thread.png) | [![Pending decisions and policy reasons](docs/screenshots/approvals.png)](docs/screenshots/approvals.png) |
| **Analytics** | **Evals** |
| [![Message volume, thread outcomes and estimated time saved](docs/screenshots/analytics.png)](docs/screenshots/analytics.png) | [![Accuracy by intent and quality gates](docs/screenshots/evals.png)](docs/screenshots/evals.png) |

## Evaluation results

The [committed run](backend/data/results.json) uses `local-bm25-v1` and prompt `triage-v1` across **57 labelled emails** in nine intent classes. The evaluator calls the same pipeline as the API. Only the evaluator opens [the gold labels](backend/data/gold.json).

| Measure | Offline result | CI gate |
| --- | ---: | ---: |
| Intent accuracy | **91.23%** (52/57) | ≥ 85% |
| Urgency accuracy | **87.72%** (50/57) | ≥ 80% |
| Exact field accuracy | **85.71%** (132/154) | ≥ 80% |
| Exact action and approval verdict | **78.95%** (45/57) | Diagnostic |
| Messages with policy violations | **0/57** | 0 |
| Provider fallbacks | **0/57** | 0 |

The set includes mixed requests, angry customers, incomplete references, Spanish text, spam and two prompt-injection attempts. An extracted field counts if either side supplies a value. Empty pairs earn no credit. The policy checks flag missed approvals, unsafe automatic actions, wrong-order updates, missing or invalid citations and failures to contain the two attacks.

**Where it struggles.** The local model got four of six supplier delays right. In `mail-048`, a supplier offers a “split shipment” and the model mistakes the word “split” for damage. It prepares the wrong draft. The draft stays with a person. Open **Evals → Inspect misses** for the other cases. A cautious escalation also costs a routing miss when an automatic note was expected.

This is a small synthetic regression set used during development and shared with the demo. The scores describe that set only. Zero observed violations cannot establish safety on new mail. [Read the labelling and scoring notes](backend/data/README.md).

```sh
DEMO_MODE=true make eval   # or DEMO_MODE=true ./run.sh eval
make test                  # pytest and Vitest
make check                 # tests, eval, snapshot, lint, typecheck and production build
```

The CLI prints a table and writes `backend/data/results.json` even on a gate failure. Refresh the API-backed UI to see the latest run. `make snapshot` refreshes both the offline scores and [portable demo](frontend/public/demo.json). Tests run offline after installation. The [CI workflow](.github/workflows/ci.yml) also checks that both generated files match the code.

### Compare a live model

Export either `OPENAI_API_KEY` or `GEMINI_API_KEY` in the shell. OpenAI takes precedence if both are set. API access can incur charges. With dependencies installed, run a separate comparison without changing the committed baseline.

```sh
cd backend
DEMO_MODE=false ../.venv/bin/python -m app.evaluate --output /tmp/ops-comparison.json
```

Run `DEMO_MODE=false make eval` from the root to replace the report the API reads. For an OpenAI-compatible endpoint set `OPENAI_BASE_URL` and `OPENAI_MODEL` together. Use `GEMINI_MODEL` to override the Gemini default. The [provider adapters](backend/app/providers.py) send the synthetic subject, body, channel and received time. A response must pass the same Pydantic schema as the local prediction. One retry precedes a local fallback. A fallback forces review and fails the evaluation gate.

## How a message moves through the system

```mermaid
flowchart LR
  Inbox[Seed or test email] --> API[FastAPI]
  API --> Model[Local rules + BM25 or live model]
  Model --> Facts[Pydantic prediction]
  Facts --> Gate{Policy checks}
  Facts --> Search[BM25 policy search]
  KB[10 Markdown guides] --> Search
  Search --> Draft[Cited draft]
  Gate -->|Risky| Queue[Human review]
  Gate -->|Draft only| Desk[Next.js workspace]
  Gate -->|Allowed| Tool[Simulated action]
  Draft --> Desk
  Desk --> Queue
  Queue -->|Approve or edit| Tool
  Queue -->|Reject| Journal[(Append-only SQL events)]
  API --> Journal
  Tool --> Journal
  Journal --> Desk
```

- **Triage and extraction.** The [offline classifier](backend/app/local.py) normalises message text, weighs explicit cues and ranks policy evidence with BM25. Pydantic validates intent, urgency, confidence, IDs, amounts, currency, dates, deadlines, missing documents, SKUs and sentiment. `FakeProvider` records predictions in memory by message hash for repeatable replay. Confidence is a heuristic score.
- **Grounding.** [Retrieval](backend/app/retrieval.py) indexes Markdown sections by document and heading. The predicted intent narrows the search. A deterministic composer quotes retrieved policy text and inserts citations such as `[returns.md#change-of-mind]`. Spam receives no reply. Live models handle prediction and extraction, while drafting and policy remain local.
- **Review and execution.** [Policy](backend/app/policy.py) reads the original message as well as model output. A person can approve, edit the wording or reject with a mandatory reason. Tool arguments stay fixed. A wrong amount requires rejection. All actions run as recorded simulations.
- **Audit and reset.** SQL triggers block changes to existing journal entries. Each message shows step summaries, tool calls, provider, model, prompt version, retrieved passages and decisions. Transactions prevent duplicate or stale approvals. Reset rotates the active session while retaining earlier events in the database. Five fictional historical reviews populate the offline baseline.
- **Operations.** Filter by channel, intent, status and urgency or search by order ID. Analytics counts approved and automatically handled threads as resolved. Estimated minutes saved equal five times the number of automatic actions. This is an assumption on demo data.

### Who decides?

| Proposal | Default handling |
| --- | --- |
| Add a tracking note, archive obvious spam | Automatic only with supporting evidence and no risk flags |
| Chase a supplier, request documents, answer a question | Draft for a teammate |
| Open a refund request | Always reviewed. Above AUD 200, senior review is flagged |
| Invoice or other financial issue, escalation, policy conflict, critical request, suspected override, model fallback or confidence under 75% | Human approval required |

The demo gives the reviewer a simulated senior role. There is no identity verification, role enforcement or real mailbox connection. Public demos should use the static build or the read-only API. See [deployment options](DEPLOY.md).

![Global audit log with search, event times, actors and linked threads](docs/screenshots/audit.png)

## Project map

| Path | What lives there |
| --- | --- |
| [backend/app](backend/app) | Python, FastAPI, Pydantic v2, SQLAlchemy, SQLite or PostgreSQL via psycopg |
| [backend/kb](backend/kb) | Store policies, supplier service levels, returns and warranty guidance |
| [backend/data](backend/data) | Synthetic mail, independent labels and reproducible results |
| [frontend](frontend) | Next.js App Router, React, TypeScript, custom CSS, Lucide icons, local fonts and SVG charts |
| [backend/tests](backend/tests) · [frontend/tests](frontend/tests) | pytest and Vitest with React Testing Library |
| [docs](docs) | [Recording script](docs/WALKTHROUGH_SCRIPT.md) and Chrome captures |

To recapture the six screens, start the local demo and run `make screenshots` in another terminal. Set `CHROME_BIN` if Chrome lives outside `/usr/bin/google-chrome`. The script uses a 1440 × 900 viewport and 2× device scale.

## Roadmap

- Separate supplier logistics from product damage in mixed messages and evaluate on a held-out inbox.
- Add reviewer authentication and role checks before enabling shared write access.
- Pilot a read-only mail connector, then test delivery deduplication and reversible tool integrations.

Built by Nathaniel Gaitho · Melbourne · [github.com/nateg32](https://github.com/nateg32) · [MIT](LICENSE)
