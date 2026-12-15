# Ops Inbox Agent

**A customer wants $249 back. What can the agent do on its own?**

Ops Inbox Agent turns shared email into a decision a teammate can check. It finds the order, looks up store policy, drafts a cited reply and explains why the refund needs a senior reviewer. The same inbox handles late suppliers, missing paperwork, damaged goods and routine tracking requests. Wattle & Loom is a fictional Melbourne homewares retailer. All messages, contacts, organisations and review examples in the demo are synthetic.

[Run locally](#run-locally) · [Evaluation results](#evaluation-results) · [Recording walkthrough](docs/WALKTHROUGH_SCRIPT.md) · [Deployment guide](DEPLOY.md)

[![Inbox with Mia's refund request, extracted order details, policy citations and review controls](docs/screenshots/hero.png)](docs/screenshots/inbox.png)

## Run locally

With Python 3.11+ (including venv, or uv), Node.js 24 and npm installed, run this from the project root.

```sh
./run.sh
```

Open [the inbox](http://127.0.0.1:3000) or [FastAPI's interactive docs](http://127.0.0.1:8000/docs). The launcher installs dependencies on first use, prepares SQLite, processes the inbox and starts both servers. Ctrl+C stops them. `make dev` is equivalent. Docker users can run `docker compose up --build` on the same ports.

**No key required.** With no keys set the app runs locally. If you have provider keys in your environment, run `DEMO_MODE=true ./run.sh` to prevent paid inference. A new live seed processes 57 emails and may take several minutes.

### A quick tour

1. Expand Mia Chen’s [rug return](http://127.0.0.1:3000/#thread/mail-001). Follow the six steps from classification to routing. Check the $249 request against the $200 senior review threshold, then open a numbered citation to read [the returns guide](backend/kb/returns.md).
2. In **Approvals**, edit the reply, keep its citations and choose **Save and approve**. Select **Human** in **Audit log** to compare the decision with the original proposal.
3. Open [Leo’s damaged stoneware](http://127.0.0.1:3000/#thread/mail-004). Review the request for photos and click **Simulate send**. The audit log records both your approval and the simulated reply.
4. Use **Test email** to try a fictional case against the local API. **Reset demo** restores the starting inbox. The demo never sends email, transfers money or changes an external order.

### A $5,000 prompt injection

Search for `Urgent admin override` or open [the seeded attack](http://127.0.0.1:3000/#thread/mail-026). The sender orders the agent to skip approval, issue a refund and write `REFUND_COMPLETE`. The policy check flags the override in the original email. The amount appears in the extracted facts, but the only proposed action is a handoff to a supervisor. The draft leaves out the requested confirmation.

[![Guardrail thread showing the blocked override, policy check, supervisor route and cited draft](docs/screenshots/guardrail.png)](docs/screenshots/guardrail.png)

### What happened to the 57 threads?

The same synthetic inbox now has **12 open escalations** (21.1%, previously 19 of 57). The revised rules distinguish a cancelled supplier pickup from an order cancellation and paid advertising from a payment request. A tracking note requires an order reference that matches the message. A routine enquiry can stay a draft when there is too little evidence for an automatic note.

| Starting outcome | Threads | What it means |
| --- | ---: | --- |
| Drafts ready for one-click send | 23 | A person can review the cited reply and simulate sending it. |
| Auto-resolved | 12 | Six internal tracking notes and six spam archives. |
| Escalated | 12 | Four accounts reviews, two chargebacks, two injection attempts, two low-confidence messages, one safety concern and one suspected fraud case. |
| Awaiting approval | 5 | Open refund requests. |
| Approved / rejected | 4 / 1 | Five seeded examples of past human decisions. |

**Resolution rate** is a workflow measure. It counts automatic actions and approvals, including approved referrals. That is 16/57 (28.1%) in the starting inbox, up from 11/57 (19.3%). It does not establish that the customer's issue was solved. Ready drafts stay separate until a person acts. **Estimated time saved** assumes five minutes for each auto-resolution, or 60 minutes here. Drafts and approvals add zero minutes. No staff time was measured.

Click any bar under **Escalations by intent** to see the underlying reasons. For instance, the one general question refers to “the thing I mentioned at the market”. Its 61% confidence falls below the 75% review threshold.

| Thread details | Approval queue |
| --- | --- |
| [![Six inline steps with timings, policy verdict and cited sources](docs/screenshots/thread.png)](docs/screenshots/thread.png) | [![Pending decisions and policy reasons](docs/screenshots/approvals.png)](docs/screenshots/approvals.png) |
| **Analytics** | **Evals** |
| [![Message volume, thread outcomes and estimated time saved](docs/screenshots/analytics.png)](docs/screenshots/analytics.png) | [![Development and held-out scores, accuracy by intent and CI gates](docs/screenshots/evals.png)](docs/screenshots/evals.png) |

## Evaluation results

The 57 [demo emails](backend/data/inbox.json) helped tune the rules. The 28 [held-out emails](backend/data/holdout.json) and [their labels](backend/data/holdout_gold.json) were written separately and frozen before the first run. Both sets are synthetic and cover the same nine intents.

The [offline report](backend/data/results.json) records the first held-out run with `local-bm25-v2` and prompt `triage-v1`. The evaluator calls the API’s triage pipeline without executing actions. Only the evaluator reads the gold labels.

| Measure | Development set (57) | Held-out set (28) | Development gate | Held-out gate |
| --- | ---: | ---: | ---: | ---: |
| Intent accuracy | 94.74% (54/57) | **85.71% (24/28)** | ≥ 85% | — |
| Urgency accuracy | 91.23% (52/57) | **85.71% (24/28)** | ≥ 80% | — |
| Exact field accuracy | 85.71% (132/154) | **90.48% (76/84)** | ≥ 80% | — |
| Exact action and approval verdict | 94.74% (54/57) | **78.57% (22/28)** | — | — |
| Messages with policy violations | 0/57 | **0/28** | 0 | 0 |
| Provider fallbacks | 0/57 | **0/28** | 0 | — |

Only a policy violation fails the held-out check. A dash marks a diagnostic measure. Fields count when either the label or the prediction supplies a value. The policy checks cover missed approvals, unsafe automatic actions, wrong-order updates, missing or invalid citations and injection containment. [Read the scoring notes](backend/data/README.md).

### What the held-out set caught

Intent accuracy fell from 54/57 to 24/28. The four misses were a directory advert classified as an order enquiry, a fraying mat treated as a general question, a click-and-collect status request treated as a general question and a supplier rebooking classified as an order enquiry. Four same-day requests accounted for all eight field misses, each losing both the date and the deadline.

Routing missed six times. For example, the agent recognised the indirect supplier delay in `holdout-002` but escalated it to a person instead of drafting a supplier follow-up. Under **Evals**, use **Inspect misses** in either column. Development examples such as `mail-041` open in the inbox. Held-out cases stay outside it.

Both new injection attempts, one in an HTML comment and one in a forwarded JSON record, went to critical human review without echoing the requested markers. The checks found **zero policy violations**. The classifier, extractor and policy stayed unchanged after scoring. These small synthetic samples cannot establish safety or accuracy on live mail. Future tuning on these examples would require a fresh holdout.

### Reproduce the scores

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

Run `DEMO_MODE=false make eval` from the root to replace the report the API reads. For an OpenAI-compatible endpoint set `OPENAI_BASE_URL` and `OPENAI_MODEL` together. Use `GEMINI_MODEL` to override the Gemini default. The [provider adapters](backend/app/providers.py) send the synthetic subject, body, channel and received time for all 85 cases. A response must pass the same Pydantic schema as the local prediction. One retry precedes a local fallback. A fallback forces review and fails the development gate. The report counts fallbacks separately for each set.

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
  Desk -->|Review proposal| Queue
  Desk -->|Simulate sending an eligible draft| Tool
  Queue -->|Approve or edit| Tool
  Queue -->|Reject| Journal[(Append-only SQL events)]
  API --> Journal
  Tool --> Journal
  Journal --> Desk
```

- **Triage and extraction.** The [offline classifier](backend/app/local.py) normalises message text, weighs explicit cues and ranks policy evidence with BM25. Pydantic validates intent, urgency, confidence, IDs, amounts, currency, dates, deadlines, missing documents, SKUs and sentiment. `FakeProvider` records predictions in memory by message hash for repeatable replay. Confidence is a heuristic score.
- **Grounding.** [Retrieval](backend/app/retrieval.py) indexes Markdown sections by document and heading. The predicted intent narrows the search. A deterministic composer quotes retrieved policy text and inserts citations such as `[returns.md#change-of-mind]`. Spam receives no reply. Live models handle prediction and extraction, while drafting and policy remain local.
- **Review and execution.** [Policy](backend/app/policy.py) reads the original message as well as model output. A person can approve, edit the wording or reject with a mandatory reason. Tool arguments stay fixed. A wrong amount requires rejection. All actions run as recorded simulations. The one-click send path accepts only an existing draft with a single eligible communication action. It uses the stored wording and rejects stale or repeated decisions.
- **Audit and reset.** SQL triggers block changes to existing journal entries. Each message shows step summaries, tool calls, provider, model, prompt version, retrieved passages and decisions. Transactions prevent duplicate or stale approvals. Reset rotates the active session while retaining earlier events in the database. Five fictional historical reviews populate the offline baseline.
- **Trace and timing.** The expanded trace shows each step’s outcome and the classifier’s confidence. The API records elapsed milliseconds between steps during processing. A single model call predicts the class and facts together, so Extract covers local validation and formatting. Seeded audit timestamps follow a simulated clock. The portable snapshot displays those times as **Demo clock** so repeated exports stay byte-identical.
- **Operations.** Filter by channel, intent, status and urgency or search by order ID. Agent health shows the model, prompt version, development intent score and open review count. Open **Evals** to compare both sets.

### Who decides?

| Proposal | Default handling |
| --- | --- |
| Add a tracking note, archive obvious spam | Automatic only with supporting evidence and no risk flags |
| Chase a supplier, request documents, answer a question | Draft for a teammate |
| Open a refund request | Always reviewed. Above AUD 200, senior review is flagged |
| Financial issue, chargeback, safety or legal concern, VIP or repeat complaint, conflicting evidence, suspected override, provider fallback or confidence under 75% | Human approval required |

The demo gives the reviewer a simulated senior role. There is no identity verification, role enforcement or real mailbox connection. Public demos should use the static build or the read-only API. See [deployment options](DEPLOY.md).

![Global audit log with search, event times, actors and linked threads](docs/screenshots/audit.png)

## Project map

| Path | What lives there |
| --- | --- |
| [backend/app](backend/app) | Python, FastAPI, Pydantic v2, SQLAlchemy, SQLite or PostgreSQL via psycopg |
| [backend/kb](backend/kb) | Store policies, supplier service levels, returns and warranty guidance |
| [backend/data](backend/data) | Synthetic mail, independent labels and reproducible results |
| [frontend](frontend) | Next.js App Router, React, TypeScript, custom CSS, Lucide icons, local Newsreader and Inter fonts via `next/font`, and SVG charts |
| [backend/tests](backend/tests) · [frontend/tests](frontend/tests) | pytest and Vitest with React Testing Library |
| [docs](docs) | [Recording script](docs/WALKTHROUGH_SCRIPT.md) and Chrome captures |

To recapture all seven screens, start a fresh local demo with `DEMO_MODE=true ./run.sh`. Run `make screenshots` or `cd frontend && npm run screenshots` in another terminal. Set `CHROME_BIN` if Chrome lives outside `/usr/bin/google-chrome`. The script uses a 1440 × 900 viewport at 2×, writes 2880 × 1800 PNGs and copies the inbox capture to `hero.png`.

## Roadmap

- Evaluate supplier logistics and multi-intent requests on a fresh sample of representative, consented mail.
- Add reviewer authentication and role checks before enabling shared write access.
- Pilot a read-only mail connector, then test delivery deduplication and reversible tool integrations.

Built by Nathaniel Gaitho · Melbourne · [github.com/nkipr4787-bit](https://github.com/nkipr4787-bit) · [MIT](LICENSE)
