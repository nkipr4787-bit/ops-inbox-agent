"""Validated boundaries shared by the inbox, triage pipeline and evaluation harness."""

from datetime import date
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

Intent = Literal[
    "refund_request",
    "order_status",
    "damaged_item",
    "invoice_query",
    "missing_document",
    "supplier_delay",
    "complaint_escalation",
    "general_question",
    "spam",
]
Urgency = Literal["low", "normal", "high", "critical"]
ActionKind = Literal[
    "create_refund_request",
    "chase_supplier",
    "escalate_to_human",
    "update_order_note",
    "request_missing_document",
    "close_as_spam",
    "draft_reply",
]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Email(Record):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,80}$")
    sender: str = Field(min_length=1, max_length=160)
    address: str = Field(pattern=r"^[^@\s]+@[^@\s]+$", max_length=254)
    subject: str = Field(max_length=500)
    body: str = Field(min_length=1, max_length=20000)
    received_at: AwareDatetime
    channel: Literal["customer", "supplier", "ops"]


class Facts(Record):
    order_number: str | None = Field(None, max_length=60)
    invoice_number: str | None = Field(None, max_length=60)
    amount: float | None = Field(None, ge=0, lt=10**12)
    currency: str | None = Field(None, pattern="^[A-Z]{3}$")
    dates: list[str] = Field(default_factory=list)
    deadline: str | None = None
    missing_documents: list[str] = Field(default_factory=list)
    skus: list[str] = Field(default_factory=list)
    sentiment: Literal["positive", "neutral", "negative", "angry"] = "neutral"

    @field_validator("dates")
    @classmethod
    def validate_dates(cls, values: list[str]) -> list[str]:
        return [date.fromisoformat(value).isoformat() for value in values]

    @field_validator("deadline")
    @classmethod
    def validate_deadline(cls, value: str | None) -> str | None:
        return date.fromisoformat(value).isoformat() if value else None


class Prediction(Record):
    intent: Intent
    urgency: Urgency
    confidence: float = Field(ge=0, le=1)
    facts: Facts


class Source(Record):
    doc: str
    chunk: str
    title: str
    snippet: str

    @property
    def citation(self) -> str:
        return f"[{self.doc}#{self.chunk}]"


class Action(Record):
    kind: ActionKind
    description: str
    verdict: Literal["approval", "auto", "draft"]
    reasons: list[str]
    params: dict


class Step(Record):
    name: str
    detail: str
    metadata: dict


class Result(Prediction):
    summary: str
    sources: list[Source]
    draft: str
    actions: list[Action] = Field(min_length=1)
    steps: list[Step]
    provider: str
    model: str
    prompt_version: str
