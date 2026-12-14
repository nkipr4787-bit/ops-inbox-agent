"""Create or reuse a processed baseline. Human examples are explicit demo fixtures."""

import hashlib
import os
from datetime import timedelta
from uuid import uuid4

from sqlalchemy import Engine, select

from .agent import triage
from .database import Message, Workspace, transaction
from .evaluate import load_emails
from .providers import PROMPT_VERSION, FakeProvider, Provider
from .schemas import Email
from .service import DATA, Decision, decide, ingest, pending

# Historical reviews illustrate the lifecycle. They never influence inference or evals.
HISTORY = {
    "mail-027": Decision(choice="approve", reason="Accounts can reconcile the discrepancy."),
    "mail-037": Decision(
        choice="edit",
        reason="Keep the existing correspondence with the case.",
        description="Escalate to a supervisor with the full complaint history.",
    ),
    "mail-040": Decision(choice="approve", reason="Ask accounts to check the invoice currency."),
    "mail-044": Decision(choice="approve", reason="Open the cancellation request for review."),
    "mail-050": Decision(
        choice="reject", reason="Ask for the delivery date before escalating this late return."
    ),
}


def fingerprint(provider: Provider, emails: list[Email]) -> str:
    # Include the pipeline so stale predictions don't survive policy updates.
    key = [
        "seed-v1",
        os.getenv("SEED_VERSION", ""),
        PROMPT_VERSION,
        provider.name,
        provider.model,
        getattr(provider, "base_url", ""),
    ]
    digest = hashlib.sha256("\n".join(key).encode())
    for email in emails:
        digest.update(email.model_dump_json().encode())
    pipeline = ["agent", "local", "policy", "providers", "retrieval", "schemas"]
    modules = [DATA.parent / "app" / f"{name}.py" for name in pipeline]
    for path in [*modules, *sorted((DATA.parent / "kb").glob("*.md"))]:
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()


def initialise(
    engine: Engine, provider: Provider, *, run_id: str | None = None, timed: bool = True
):
    emails = load_emails()
    seed_id = fingerprint(provider, emails)
    with transaction(engine, write=True, setup=True) as db:
        workspace = db.get(Workspace, 1)
        if workspace and workspace.seed_id == seed_id:
            return
        if not db.scalar(select(Message.thread_id).where(Message.scope == seed_id).limit(1)):
            for email in sorted(emails, key=lambda e: e.received_at):
                result = triage(email, provider, timed=timed)
                ingest(db, seed_id, email, result, seeded=True)
                # Never auto-approve new messages or live provider predictions.
                if isinstance(provider, FakeProvider) and email.id in HISTORY and pending(result):
                    decide(
                        db,
                        seed_id,
                        email.id,
                        result,
                        HISTORY[email.id],
                        simulated_at=email.received_at + timedelta(minutes=2),
                    )
        db.merge(Workspace(id=1, seed_id=seed_id, run_id=run_id or uuid4().hex))
