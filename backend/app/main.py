"""FastAPI for a fictional single-workspace inbox. No outbound email or payments."""

import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select

from .agent import triage
from .database import Message, Workspace, connect, transaction
from .providers import FakeProvider, Provider, get_provider
from .schemas import Email
from .seed import initialise
from .service import Review, RunRequest, State, ingest, record, review, send_draft, state

LOCAL_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def create_app(*, database_url: str | None = None, provider: Provider | None = None) -> FastAPI:
    engine = connect(database_url or os.getenv("DATABASE_URL", "sqlite:///./inbox.db"))
    provider = provider or get_provider()
    origins = [s.strip().rstrip("/") for s in os.getenv("CORS_ORIGINS", LOCAL_ORIGINS).split(",")]
    read_only = os.getenv("READ_ONLY", "").lower() in {"true", "1", "yes", "on"}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        try:
            initialise(engine, provider)
            yield
        finally:
            engine.dispose()

    api = FastAPI(title="Ops Inbox Agent", lifespan=lifespan)
    api.state.engine = engine

    @api.middleware("http")
    async def guard_writes(request: Request, call_next):
        if request.method == "POST":
            # CORS alone doesn't stop a cross-site form posting to a bodyless endpoint.
            if read_only:
                return JSONResponse({"detail": "This inbox is read-only."}, status_code=403)
            origin = request.headers.get("origin")
            if origin and origin not in origins and origin != str(request.base_url).rstrip("/"):
                return JSONResponse({"detail": "Origin is not allowed."}, status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    api.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    @api.get("/health")
    def health():
        return {"status": "ok"}

    @api.get("/api/state")
    def current_state() -> State:
        with transaction(engine) as db:
            return state(db, db.get(Workspace, 1), read_only)

    @api.post("/api/threads", status_code=201)
    def new_thread(email: Email) -> State:
        if not isinstance(provider, FakeProvider):
            raise HTTPException(403, "Custom messages are only available in local model mode.")
        with transaction(engine, write=True) as db:
            workspace = db.get(Workspace, 1)
            if db.scalar(
                select(Message.thread_id).where(
                    Message.scope.in_([workspace.seed_id, workspace.run_id]),
                    Message.thread_id == email.id,
                )
            ):
                raise HTTPException(409, "That message ID already exists.")
            ingest(db, workspace.run_id, email, triage(email, provider, timed=True))
            return state(db, workspace, read_only)

    @api.post("/api/threads/{thread_id}/decision")
    def make_decision(thread_id: str, request: Review) -> State:
        with transaction(engine, write=True) as db:
            workspace = db.get(Workspace, 1)
            review(db, workspace, thread_id, request)
            return state(db, workspace, read_only)

    @api.post("/api/threads/{thread_id}/send")
    def simulate_send(thread_id: str, request: RunRequest) -> State:
        with transaction(engine, write=True) as db:
            workspace = db.get(Workspace, 1)
            send_draft(db, workspace, thread_id, request.run_id)
            return state(db, workspace, read_only)

    @api.post("/api/reset")
    def reset() -> State:
        with transaction(engine, write=True) as db:
            workspace = db.get(Workspace, 1)
            previous_id = workspace.run_id
            workspace.run_id = uuid4().hex
            record(
                db,
                workspace.run_id,
                "",
                datetime.now(UTC),
                "system",
                "Demo reset",
                "Restored the original inbox.",
                {"previous_run_id": previous_id},
            )
            return state(db, workspace, read_only)

    return api


app = create_app()
