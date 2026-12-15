# Publishing Ops Inbox Agent

For a public portfolio, start with the standalone Vercel demo. Visitors can review the same inbox independently. Add the Render API for server-side triage and a database. The repository contains configuration only. No hosted resources or credentials are included.

## 1. Create the repository when ready

Create an empty GitHub repository named `nkipr4787-bit/ops-inbox-agent` without starter files. Authenticate Git with a GitHub account that can write to the repository. From the project root, run the following **only when you intend to publish**.

```sh
git remote add origin https://github.com/nkipr4787-bit/ops-inbox-agent.git && git push -u origin main
```

The [CI workflow](.github/workflows/ci.yml) runs offline inference, verifies both generated JSON files, runs tests and builds Next.js. Keep secrets in the hosting platform or your shell.

## 2. Publish the interactive frontend

1. Sign into Vercel, grant it access to the GitHub repository and import the project.
2. Set **Root Directory** to `frontend` and Node.js to 24.x. Select the Next.js preset. The install and build commands are `npm ci` and `npm run build`. The [Next.js static export](https://nextjs.org/docs/app/guides/static-exports) writes `out/`. Vercel can use the framework defaults. [Vercel build settings](https://vercel.com/docs/builds/configure-a-build) cover root and output directories.
3. Leave `NEXT_PUBLIC_API_URL` unset for the standalone demo. Deploy and copy the production HTTPS origin, without a trailing slash.
4. Check the **Browser demo** badge. Edit Mia's proposal, open the human audit events and reload. Changes stay in memory in that browser tab until reload or reset. Search, review, charts and evaluation details work with no Python server. Custom triage needs the local-model API.

The bundled [snapshot](frontend/public/demo.json) contains synthetic data only. Run `make snapshot` locally after KB, pipeline or dataset changes, and include both generated JSON files in the next commit. Preview the standalone build with `cd frontend && npm ci && npm run build && python3 -m http.server 3000 --bind 127.0.0.1 --directory out`.

## 3. Optional Render backend

1. Sign into Render and connect the GitHub repository. Choose **New → Blueprint** and select `main`. Use the root [render.yaml](render.yaml). It defines one Python web service, with `backend` as its root. [Render Blueprint reference](https://render.com/docs/blueprint-spec) and [FastAPI setup](https://render.com/docs/deploy-fastapi) document these fields.
2. At the prompt for `CORS_ORIGINS`, enter the exact Vercel production origin from step 2, including `https://`. Use comma-separated origins for additional controlled frontends. The blueprint starts with `DEMO_MODE=true` and `READ_ONLY=true`.
3. Apply the blueprint. Render runs `pip install -r requirements.txt` and `uvicorn app.main:app --host 0.0.0.0 --port $PORT`. Check that `/health` returns `{"status":"ok"}` and `/api/state` returns the demo threads.
4. In the Vercel project set `NEXT_PUBLIC_API_URL` to the Render service origin, without a trailing slash or `/api`. Redeploy the frontend. [Next.js inlines public variables at build time](https://nextjs.org/docs/app/guides/environment-variables). No key belongs in the browser.
5. Check for **Read-only demo**. An unreachable API on initial load uses the bundled inbox with a visible warning and a reconnect option. A failed write reports an error and does not switch data stores.

The free service uses disposable SQLite. Render documents [when local files are lost](https://render.com/docs/free). For durable data supply a private PostgreSQL connection string in `DATABASE_URL`. Use a database role that can create the application tables, functions and triggers. The schema initialises on first startup. Changing the URL starts with the data in the new database.

### Operating boundaries

The API has one shared workspace and simulated reviewer identity. **Keep the public API read-only.** CORS restricts browser origins and does not authenticate users. For a private interactive deployment, protect the service and update the blueprint's `READ_ONLY` setting to `false`. Then verify a decision, refresh the page, check its audit record, and reset. Anyone with API write access can review, add local test messages and reset the shared demonstration. Use fictional content only. Older sessions and test messages remain in the database.

| Variable | Where | Behaviour |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | Frontend build | Empty for standalone. The dev launcher sets `http://127.0.0.1:8000`. |
| `DATABASE_URL` | API | Defaults to `sqlite:///./inbox.db` in the backend. Accepts `postgresql://` and `postgresql+psycopg://` URLs. Compose mounts a local volume under `/state`. |
| `CORS_ORIGINS` | API | Comma-separated origins. Local defaults allow localhost and 127.0.0.1 on port 3000. |
| `READ_ONLY` | API | Defaults to false locally. True blocks all POST routes. |
| `DEMO_MODE` | API and evaluator | True forces local inference. Otherwise a configured key selects a live model. With no key, inference is local. |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` | API and evaluator | First choice if keyed. Defaults to [gpt-5-mini](https://developers.openai.com/api/docs/models/gpt-5-mini) and `https://api.openai.com/v1`. The endpoint must accept Chat Completions JSON mode. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | API and evaluator | Defaults to `gemini-3.5-flash-lite` via [Gemini's OpenAI-compatible endpoint](https://ai.google.dev/gemini-api/docs/openai). |
| `SEED_VERSION` | API | Optional non-secret cache version. Change it and restart for a fresh seed after correcting a key or a provider outage. |

Set environment variables in your shell for the local launcher. Provider credentials belong on the backend only. Live evaluation and initial seeding each send up to two inference requests per synthetic message. Charges and latency depend on the provider. Live mode does not accept user-submitted test email. Reset reuses the processed seed. A different model, KB, input set, pipeline fingerprint or new seed version can cause a new billable run. For a hosted comparison, provision durable storage first and change the `DEMO_MODE` setting in the blueprint.

## Local API surface

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Startup probe |
| `GET /api/state` | Active run, ordered threads, decisions, events and latest eval report |
| `POST /api/threads` | Triage a validated fictional email with the local provider |
| `POST /api/threads/{id}/decision` | Pass the current `run_id`, a `choice` of approve, edit or reject, and a `reason`. Edits accept `draft` and `description`. Rejections require a reason. |
| `POST /api/threads/{id}/send` | Pass only the current `run_id` to approve and simulate sending an eligible stored draft. No external email is sent. Stale, ineligible or repeated requests return HTTP 409. |
| `POST /api/reset` | Start a new session on the original seed. Stale or repeated decisions return HTTP 409. |

Explore the request schemas at [local Swagger UI](http://127.0.0.1:8000/docs).
