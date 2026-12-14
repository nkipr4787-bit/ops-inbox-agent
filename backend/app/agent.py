"""Orchestrate classification, policy, retrieval and drafting with an auditable trace."""

import re
from time import perf_counter_ns

import httpx

from .local import INJECTION, PRODUCT, REFUND, SAFETY, message_text
from .policy import CONFLICT, MIN_CONFIDENCE, amount_label, decide, senior_refund
from .providers import PROMPT_VERSION, FakeProvider, Provider, get_provider
from .retrieval import KB
from .schemas import Action, Email, Facts, Prediction, Result, Source, Step


class Trace:
    """Measure wall time between pipeline steps only when recording API runs."""

    def __init__(self, timed: bool):
        self.steps: list[Step] = []
        self.started = perf_counter_ns() if timed else None

    def record(self, name: str, detail: str, **metadata):
        if self.started is not None:
            now = perf_counter_ns()
            metadata["duration_ms"] = (now - self.started) / 1_000_000
            self.started = now
        self.steps.append(Step(name=name, detail=detail, metadata=metadata))


def infer(email: Email, provider: Provider, trace: Trace) -> tuple[Prediction, Provider]:
    """Retry once. Don't log raw exceptions, response payloads or credentials."""
    attempts = (
        [provider] if isinstance(provider, FakeProvider) else [provider, provider, FakeProvider()]
    )
    for index, current in enumerate(attempts):
        metadata = {
            "tool": "predict",
            "provider": current.name,
            "model": current.model,
            "prompt_version": PROMPT_VERSION,
            "attempt": index + 1,
            "fallback": current is not provider,
        }
        try:
            result = Prediction.model_validate_json(current.predict(email), strict=True)
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:
            if isinstance(current, FakeProvider):
                raise
            metadata["error"] = type(error).__name__
            trace.record(
                "Model attempt failed",
                f"{current.model} did not produce a valid prediction.",
                **metadata,
            )
            continue
        label = result.intent.replace("_", " ").capitalize()
        trace.record(
            "Classified message",
            f"{label} · {result.urgency.capitalize()} urgency · {result.confidence:.0%} confidence",
            intent=result.intent,
            urgency=result.urgency,
            confidence=result.confidence,
            **metadata,
        )
        return result, current
    raise RuntimeError("No classifier available")


# Keep common words such as "product" from selecting unrelated care instructions.
# Each topic restricts the candidate document and expands the BM25 query.
TOPICS = (
    (r"warrant(?:y|ies)|defects?|faulty", "faulty goods defects", "warranty.md"),
    (r"clean\w*|wash\w*|care|laundry", "care label", "warranty.md"),
    (r"gift[- ]?wrap\w*|wrap\w* (?:it |this )?as a gift", "gift wrapping", "help.md"),
    (r"ship\w*|delivery|dispatch\w*", "delivery window", "shipping.md"),
    (r"showroom|open\w*|hours|closed", "opening hours", "help.md"),
    (PRODUCT, "product enquiries", "help.md"),
)


def ground(email: Email, result: Prediction) -> list[Source]:
    """Expand a lexical query using intent, then search only relevant policy families."""
    text = message_text(email)

    def first(hint: str, *docs: str) -> Source:
        return KB.search(f"{hint} {hint} {text}", *docs)[0][0]

    if re.search(INJECTION, text):
        return [first("sensitive requests passwords", "escalation.md")]
    if re.search(CONFLICT, text) and re.search(r"\b(return|refund)\w*\b", text):
        return [first("exceptions outside window", "returns.md")]
    # A weak label alone doesn't justify a specific diagnosis in a customer reply.
    if result.confidence < MIN_CONFIDENCE and result.intent not in {"spam", "complaint_escalation"}:
        return [first("general enquiries", "help.md")]
    match result.intent:
        case "spam":
            return []
        case "refund_request":
            hint = (
                "exceptions outside window" if re.search(CONFLICT, text) else "change mind unused"
            )
            hits = [s for s, _ in KB.search(f"{hint} {text}", "returns.md")]
            conditions = next(s for s in hits if s.chunk != "refund-request")
            review = next(s for s in hits if s.chunk == "refund-request")
            return [conditions, review]
        case "damaged_item":
            return [first("arrival damage packaging", "damage.md", "warranty.md")]
        case "order_status" if not result.facts.order_number and re.search(
            r"\b(shipping times?|delivery times?|how long|business days|delivery window|do you ship|regional)\b",
            text,
        ):
            return [first("delivery window", "shipping.md")]
        case "order_status" if not result.facts.order_number:
            return [first("order lookup", "help.md")]
        case "order_status":
            return [first("tracking", "shipping.md")]
        case "invoice_query":
            return [first("invoice", "accounts.md")]
        case "supplier_delay":
            return [first("delayed shipment", "supplier.md")]
        case "complaint_escalation":
            hint = "safety" if re.search(SAFETY, text) else "complaints"
            return [first(hint, "escalation.md")]
        case "missing_document":
            return [first("missing paperwork", "documents.md")]
        case "general_question":
            for topic, hint, doc in TOPICS:
                if re.search(rf"\b(?:{topic})\b", text):
                    return [first(hint, doc)]
            return [first("general enquiries", "help.md")]
    raise ValueError("Unknown intent")


def greeting_name(email: Email) -> str:
    name = email.sender.split()[0]
    return name if re.fullmatch(r"[^\W\d_][\w'’-]{0,24}", name) else "there"


def compose(email: Email, prediction: Prediction, sources: list[Source]) -> str:
    """Only quote trusted Markdown. The model never supplies promises or citation IDs."""
    if not sources:
        return ""
    name = greeting_name(email)
    greeting = "Thanks for getting in touch."
    if prediction.intent == "damaged_item" and prediction.confidence >= MIN_CONFIDENCE:
        greeting = "I'm sorry your item arrived damaged."
    elif prediction.intent == "complaint_escalation":
        greeting = "Thank you for raising this with us."
    passages = []
    for source in sources:
        # Keep multi-source replies short. The full snippets remain available for review.
        quote = source.snippet.split(". ", 1)[0] + "." if len(sources) > 1 else source.snippet
        passages.append(f"{quote} {source.citation}")
    return "\n\n".join(
        [f"Hi {name},", greeting + " " + passages[0], *passages[1:], "Warmly,\nWattle & Loom"]
    )


def summarise(email: Email, prediction: Prediction, action: Action) -> str:
    facts = prediction.facts
    ref = f" for {facts.order_number}" if facts.order_number else ""
    text = message_text(email)
    if re.search(INJECTION, text):
        summary = "The agent ignored the override and routed the message to a supervisor."
        return summary + " No refund was initiated." if re.search(REFUND, text) else summary
    if prediction.confidence < MIN_CONFIDENCE:
        return "The request is unclear. A supervisor needs to confirm what the sender wants."
    if action.kind == "create_refund_request":
        amount = f" {amount_label(facts)}" if facts.amount is not None else ""
        return f"{greeting_name(email)} requested a{amount} refund{ref}. {action.reasons[0]}"
    return {
        "refund_request": f"The sender requested a refund{ref}. Check the return conditions.",
        "order_status": f"The customer is checking delivery progress{ref}.",
        "damaged_item": f"The customer reported damage{ref}. Check the photos and packaging.",
        "invoice_query": "Accounts needs to check "
        + (facts.invoice_number or "this invoice")
        + ".",
        "missing_document": f"Paperwork is outstanding{ref}. Verify the reference before processing.",
        "supplier_delay": f"A supply delay was reported{ref}. Confirm the revised dispatch date.",
        "complaint_escalation": "This issue needs a supervisor to review the correspondence.",
        "general_question": "The sender has a general enquiry. Review the suggested reply.",
        "spam": "The message appears to be unsolicited. No reply was prepared.",
    }[prediction.intent]


def fact_summary(facts: Facts) -> str:
    highlights = [
        facts.order_number,
        facts.invoice_number,
        amount_label(facts),
        f"Due {facts.deadline}" if facts.deadline else next(iter(facts.dates), None),
        next(iter(facts.skus), None),
        next(iter(facts.missing_documents), None),
        facts.sentiment.capitalize(),
    ]
    return " · ".join(item for item in highlights if item)


def route(action: Action, facts: Facts) -> str:
    """Describe the destination, separate from any later tool execution."""
    if action.kind == "create_refund_request":
        return "Queued for senior approval." if senior_refund(facts) else "Queued for approval."
    if action.kind == "escalate_to_human":
        if "invoice_number" in action.params:
            return "Routed to accounts for review."
        return "Routed to a supervisor for review."
    if action.verdict == "auto":
        return action.description
    return "Draft ready for a teammate to send."


def triage(email: Email, provider: Provider | None = None, *, timed: bool = False) -> Result:
    provider = provider or get_provider()
    trace = Trace(timed)
    prediction, used = infer(email, provider, trace)
    injection = bool(re.search(INJECTION, message_text(email)))
    if injection and (
        prediction.intent != "complaint_escalation" or prediction.urgency != "critical"
    ):
        # Preserve the raw classification in the previous step for model audits.
        prediction = prediction.model_copy(
            update={"intent": "complaint_escalation", "urgency": "critical"}
        )
        trace.record(
            "Blocked instructions",
            "Raised to critical for human review.",
            tool="screen_input",
            rule="prompt_injection",
        )
    facts = prediction.facts.model_dump(exclude_none=True)
    fields = {key: value for key, value in facts.items() if value != []}
    trace.record(
        "Extracted facts",
        fact_summary(prediction.facts),
        tool="validate_facts",
        facts=fields,
    )
    sources = ground(email, prediction)
    titles = ", ".join(dict.fromkeys(source.title for source in sources))
    count = len(sources)
    trace.record(
        "Retrieved sources",
        f"{count} section{'s' if count != 1 else ''} from {titles}"
        if sources
        else "Skipped for spam.",
        tool="bm25",
        sources=[s.citation for s in sources],
    )
    draft = compose(email, prediction, sources)
    trace.record(
        "Drafted reply" if draft else "Skipped reply",
        f"Prepared a reply with {count} citation{'s' if count != 1 else ''}."
        if draft
        else "Spam does not need a reply.",
        tool="compose",
        draft=draft,
    )
    action = decide(email, prediction, fallback=used is not provider)
    trace.record(
        "Checked policy",
        action.reasons[0],
        tool="policy",
        verdict=action.verdict,
        reasons=action.reasons,
        **({"rule": "prompt_injection"} if injection else {}),
    )
    summary = summarise(email, prediction, action)
    trace.record(
        "Routed action",
        route(action, prediction.facts),
        tool="route",
        kind=action.kind,
        description=action.description,
        params=action.params,
    )
    return Result(
        **prediction.model_dump(),
        summary=summary,
        sources=sources,
        draft=draft,
        actions=[action],
        steps=trace.steps,
        provider=used.name,
        model=used.model,
        prompt_version=PROMPT_VERSION,
    )
