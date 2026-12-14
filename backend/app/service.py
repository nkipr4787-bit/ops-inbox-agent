"""Project inbox state from original model output and immutable review events."""

import json
import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Literal

from fastapi import HTTPException
from pydantic import AwareDatetime, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import Journal, Message, Workspace
from .schemas import Action, Email, Record, Result

DATA = Path(__file__).resolve().parents[1] / "data"


class Decision(Record):
    choice: Literal["approve", "edit", "reject"]
    reason: str = Field(default="", max_length=1000)
    draft: str | None = Field(default=None, min_length=1, max_length=12000)
    description: str | None = Field(default=None, min_length=1, max_length=1000)

    @model_validator(mode="after")
    def valid_choice(self):
        if self.choice == "reject" and not self.reason:
            raise ValueError("Give a reason for the rejection.")
        if self.choice != "edit" and (self.description or self.draft):
            raise ValueError("Use edit to change the draft or action description.")
        return self


class RunRequest(Record):
    run_id: str = Field(min_length=1, max_length=64)


class Review(Decision, RunRequest):
    pass


class Thread(Record):
    email: Email
    result: Result
    status: Literal[
        "awaiting_approval", "escalated", "drafted", "auto_resolved", "approved", "rejected"
    ]
    decision: Decision | None


class Event(Record):
    id: int
    thread_id: str
    at: AwareDatetime
    actor: Literal["agent", "human", "system"]
    name: str
    detail: str
    metadata: dict


class State(Record):
    run_id: str
    read_only: bool
    threads: list[Thread]
    audit: list[Event]
    evals: dict


def pending(result: Result) -> Action | None:
    return next((a for a in result.actions if a.verdict == "approval"), None)


def ready_to_send(result: Result) -> bool:
    # Only a single communication proposal can be fulfilled by a reply.
    return (
        bool(result.draft.strip())
        and len(result.actions) == 1
        and result.actions[0].verdict == "draft"
        and result.actions[0].kind in {"draft_reply", "request_missing_document", "chase_supplier"}
    )


def status(result: Result, decision: Decision | None) -> str:
    if decision:
        return "rejected" if decision.choice == "reject" else "approved"
    if action := pending(result):
        return "escalated" if action.kind == "escalate_to_human" else "awaiting_approval"
    if any(action.verdict == "draft" for action in result.actions):
        return "drafted"
    return "auto_resolved"


def state(db: Session, workspace: Workspace, read_only: bool) -> State:
    scopes = [workspace.seed_id, workspace.run_id]
    audit = []
    decisions = {}
    events = select(Journal).where(Journal.scope.in_(scopes)).order_by(Journal.id.desc())
    for entry in db.scalars(events):
        event = Event(id=entry.id, thread_id=entry.thread_id, **entry.payload)
        audit.append(event)
        if entry.decision:
            decisions[entry.thread_id] = Decision.model_validate(event.metadata["decision"])

    threads = []
    for message in db.scalars(select(Message).where(Message.scope.in_(scopes))):
        decision = decisions.get(message.thread_id)
        result = Result.model_validate(message.result)
        threads.append(
            Thread(
                email=message.email,
                result=result,
                decision=decision,
                status=status(result, decision),
            )
        )
    threads.sort(key=lambda thread: thread.email.received_at, reverse=True)
    return State(
        run_id=workspace.run_id,
        read_only=read_only,
        threads=threads,
        audit=audit,
        evals=json.loads((DATA / "results.json").read_text(encoding="utf-8")),
    )


def record(
    db: Session,
    scope: str,
    thread_id: str,
    at: datetime,
    actor: str,
    name: str,
    detail: str,
    metadata: dict,
    *,
    decision: bool = False,
):
    db.add(
        Journal(
            scope=scope,
            thread_id=thread_id,
            decision=True if decision else None,
            payload={
                "at": at.isoformat(),
                "actor": actor,
                "name": name,
                "detail": detail,
                "metadata": metadata,
            },
        )
    )


def apply_action(db: Session, scope: str, thread_id: str, at: datetime, action: Action):
    """The tool's only side effect is a recorded, workspace-local operation."""
    record(
        db,
        scope,
        thread_id,
        at,
        "system",
        "Action applied",
        action.description,
        {
            "tool": action.kind,
            "params": action.params,
            "verdict": action.verdict,
            "simulated": True,
        },
    )


def ingest(db: Session, scope: str, email: Email, result: Result, *, seeded: bool = False):
    # Keep proposed actions separate from executed tools. Fail closed if a
    # future provider adds an unsupported automatic action to its response.
    automatic = [a for a in result.actions if a.verdict == "auto"]
    if any(a.kind not in {"update_order_note", "close_as_spam"} for a in automatic):
        raise ValueError("Unsafe automatic action")
    if len([a for a in result.actions if a.verdict == "approval"]) > 1:
        raise ValueError("Only one review is supported per message")
    db.add(
        Message(
            scope=scope,
            thread_id=email.id,
            email=email.model_dump(mode="json"),
            result=result.model_dump(mode="json"),
        )
    )
    received = email.received_at if seeded else datetime.now(UTC)
    record(
        db,
        scope,
        email.id,
        received,
        "system",
        "Message received",
        email.subject,
        {"channel": email.channel, "seeded": seeded},
    )
    context = {
        "provider": result.provider,
        "model": result.model,
        "prompt_version": result.prompt_version,
    }
    for index, step in enumerate(result.steps, 1):
        at = received + timedelta(seconds=index) if seeded else datetime.now(UTC)
        record(
            db,
            scope,
            email.id,
            at,
            "agent",
            step.name,
            step.detail,
            {**context, **step.metadata},
        )
    for index, action in enumerate(automatic, len(result.steps) + 1):
        at = received + timedelta(seconds=index) if seeded else datetime.now(UTC)
        apply_action(db, scope, email.id, at, action)


def amounts(text: str) -> set[tuple[str, Decimal]]:
    aliases = {"$": "AUD", "A$": "AUD", "US$": "USD", "NZ$": "NZD", "£": "GBP", "€": "EUR"}
    pattern = r"(A\$|US\$|NZ\$|\$|AUD|USD|NZD|GBP|EUR|£|€)\s*([0-9][0-9,]*(?:\.\d+)?)"
    return {
        (aliases.get(code.upper(), code.upper()), Decimal(number.replace(",", "")))
        for code, number in re.findall(pattern, text, re.I)
    }


def check_edit(result: Result, action: Action, decision: Decision):
    draft = decision.draft or result.draft
    description = decision.description or action.description
    if (draft, description) == (result.draft, action.description):
        raise HTTPException(422, "Change the draft or description before approving the edit.")
    if result.sources and result.draft:
        citations = set(re.findall(r"\[[^\[\]]+#[^\[\]]+\]", draft))
        if not citations or not citations.issubset({source.citation for source in result.sources}):
            raise HTTPException(422, "Keep a valid policy citation in the reply.")
    # Free text is never parsed into tool arguments, even after human review.
    allowed = amounts(result.draft + " " + action.description)
    if result.facts.amount is not None:
        allowed.add((result.facts.currency or "AUD", Decimal(str(result.facts.amount))))
    if amounts(draft + " " + description) - allowed:
        raise HTTPException(422, "Amounts are locked. Reject the proposal if the amount is wrong.")


def record_decision(
    db: Session,
    scope: str,
    thread_id: str,
    action: Action,
    decision: Decision,
    *,
    simulated_at: datetime | None = None,
) -> datetime:
    name = {
        "approve": "Draft approved" if action.verdict == "draft" else "Action approved",
        "edit": "Edited and approved",
        "reject": "Action rejected",
    }
    at = simulated_at or datetime.now(UTC)
    record(
        db,
        scope,
        thread_id,
        at,
        "human",
        name[decision.choice],
        decision.reason or decision.description or action.description,
        {
            "decision": decision.model_dump(),
            "original_action": action.model_dump(),
            "reviewer": "Demo senior reviewer",
            "simulated": simulated_at is not None,
        },
        decision=True,
    )
    return at


def decide(
    db: Session,
    scope: str,
    thread_id: str,
    result: Result,
    decision: Decision,
    *,
    simulated_at: datetime | None = None,
):
    action = pending(result)
    if action is None:
        raise HTTPException(409, "This message has no pending action.")
    if decision.choice == "edit":
        check_edit(result, action, decision)
    at = record_decision(db, scope, thread_id, action, decision, simulated_at=simulated_at)
    if decision.choice != "reject":
        if decision.description:
            action = action.model_copy(update={"description": decision.description})
        apply_action(db, scope, thread_id, at, action)


def unreviewed_result(db: Session, workspace: Workspace, thread_id: str, run_id: str) -> Result:
    if run_id != workspace.run_id:
        raise HTTPException(409, "This demo has been reset. Refresh before reviewing.")
    scopes = [workspace.seed_id, workspace.run_id]
    message = db.scalar(
        select(Message).where(
            Message.scope.in_(scopes),
            Message.thread_id == thread_id,
        )
    )
    if message is None:
        raise HTTPException(404, "Message not found.")
    if db.scalar(
        select(Journal.id).where(
            Journal.scope.in_(scopes),
            Journal.thread_id == thread_id,
            Journal.decision.is_(True),
        )
    ):
        raise HTTPException(409, "This action has already been reviewed.")
    return Result.model_validate(message.result)


def review(db: Session, workspace: Workspace, thread_id: str, request: Review):
    result = unreviewed_result(db, workspace, thread_id, request.run_id)
    decision = Decision.model_validate(request.model_dump(exclude={"run_id"}))
    decide(db, workspace.run_id, thread_id, result, decision)


def send_draft(db: Session, workspace: Workspace, thread_id: str, run_id: str):
    """Record a human-initiated simulation using only the stored reply."""
    result = unreviewed_result(db, workspace, thread_id, run_id)
    if not ready_to_send(result):
        raise HTTPException(409, "This thread has no draft ready to send.")
    decision = Decision(choice="approve", reason="Approved the draft for simulated delivery.")
    at = record_decision(db, run_id, thread_id, result.actions[0], decision)
    record(
        db,
        run_id,
        thread_id,
        at,
        "system",
        "Simulated send",
        "Reply recorded in the demo. No email was sent.",
        {
            "tool": "send_reply",
            "params": {"draft": result.draft},
            "verdict": "draft",
            "simulated": True,
        },
    )
