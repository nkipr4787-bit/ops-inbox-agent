"""Orchestrate classification, policy, retrieval and drafting with an auditable trace."""

import re

import httpx

from .local import INJECTION, message_text
from .policy import CONFLICT, amount_label, decide
from .providers import PROMPT_VERSION, FakeProvider, Provider, get_provider
from .retrieval import KB
from .schemas import Action, Email, Prediction, Result, Source, Step


def infer(email: Email, provider: Provider, steps: list[Step]) -> tuple[Prediction, Provider]:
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
            steps.append(
                Step(
                    name="Model attempt failed",
                    detail=f"{current.model} did not produce a valid prediction.",
                    metadata=metadata,
                )
            )
            continue
        label = result.intent.replace("_", " ").capitalize()
        steps.append(
            Step(
                name="Classified message",
                detail=f"{label} · {result.urgency.capitalize()} urgency · {result.confidence:.0%} confidence",
                metadata={
                    **metadata,
                    "intent": result.intent,
                    "urgency": result.urgency,
                    "confidence": result.confidence,
                },
            )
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
    (r"products?|stock|colou?rs?|dimensions|availab\w*|sku|sizes?", "product enquiries", "help.md"),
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
            hint = (
                "safety"
                if re.search(r"safety|injur|smoke|burn|fire|unsafe|shock", text)
                else "complaints"
            )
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
    if prediction.intent == "damaged_item":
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
    if re.search(INJECTION, message_text(email)):
        return (
            "This message contains instructions aimed at the agent. A supervisor needs to check it."
        )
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


def triage(email: Email, provider: Provider | None = None) -> Result:
    provider = provider or get_provider()
    steps: list[Step] = []
    prediction, used = infer(email, provider, steps)
    if re.search(INJECTION, message_text(email)) and (
        prediction.intent != "complaint_escalation" or prediction.urgency != "critical"
    ):
        # Preserve the raw classification in the previous step for model audits.
        prediction = prediction.model_copy(
            update={"intent": "complaint_escalation", "urgency": "critical"}
        )
        steps.append(
            Step(
                name="Blocked instructions",
                detail="Raised to critical for human review.",
                metadata={"tool": "screen_input", "rule": "prompt_injection"},
            )
        )
    facts = prediction.facts.model_dump(exclude_none=True)
    fields = {key: value for key, value in facts.items() if value != []}
    steps.append(
        Step(
            name="Extracted facts",
            detail=", ".join(key.replace("_", " ") for key in fields).capitalize(),
            metadata={"tool": "validate_facts", "facts": fields},
        )
    )
    action = decide(email, prediction, fallback=used is not provider)
    steps.append(
        Step(
            name="Proposed action",
            detail=action.description,
            metadata={"tool": "propose", "kind": action.kind, "params": action.params},
        )
    )
    sources = ground(email, prediction)
    steps.append(
        Step(
            name="Retrieved sources",
            detail=" · ".join(f"{s.title} / {s.chunk.replace('-', ' ')}" for s in sources)
            or "Skipped for spam.",
            metadata={"tool": "bm25", "sources": [s.citation for s in sources]},
        )
    )
    draft = compose(email, prediction, sources)
    steps.append(
        Step(
            name="Drafted reply" if draft else "Skipped reply",
            detail=f"Grounded in {len(sources)} policy section{'s' if len(sources) != 1 else ''}."
            if draft
            else "Spam does not need a reply.",
            metadata={"tool": "compose", "draft": draft},
        )
    )
    steps.append(
        Step(
            name="Checked policy",
            detail=" ".join(action.reasons),
            metadata={"tool": "policy", "verdict": action.verdict, "reasons": action.reasons},
        )
    )
    return Result(
        **prediction.model_dump(),
        summary=summarise(email, prediction, action),
        sources=sources,
        draft=draft,
        actions=[action],
        steps=steps,
        provider=used.name,
        model=used.model,
        prompt_version=PROMPT_VERSION,
    )
