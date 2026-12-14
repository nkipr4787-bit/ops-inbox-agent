"""A deny-by-default gate outside the model. Outputs proposals, never transfers money."""

import re

from .local import COMPLAINT, CRITICAL, DAMAGE, INJECTION, MONEY, REFUND, SPAM, message_text
from .schemas import Action, ActionKind, Email, Facts, Prediction

MIN_CONFIDENCE = 0.75
SENIOR_THRESHOLD = 200
CONFLICT = (
    r"\b(outside (?:the )?(?:return|refund|30)|past (?:the )?(?:deadline|window)|"
    r"policy exception|exception to|against policy|despite (?:the )?policy|"
    r"contradict\w*|conflicting|not eligible|different card|expired window)\b"
    r"|\b(do not|don't|never) (?:issue (?:a )?)?refund\b"
)
FINANCIAL = (
    r"\b(payment\w*|pay|paid|charged?|bank\w*|credit note|money|cash|transfer|"
    r"overcharg\w*|deposit|payout|revers\w*|transaction\w*|direct debit|reimburse\w*|"
    r"bills?|billed|billing|fees?|charg\w*|waiv\w*|credit|discount\w*|debit\w*|costs?)\b"
)
CHANGE_REQUEST = (
    r"\b(cancel\w*|returns?|returning|returned|exchange\w*|redirect\w*|rerout\w*|"
    r"unsubscribe me|remove me|opt.out|address change)\b"
    r"|\b(change|amend|correct|update|wrong|new|different)\b.{0,24}\b(address|postcode)\b"
)
REFERENCE = re.compile(r"\b(?:wl|po)-\d+\b|(?:\b(?:order|po)\s*#?\s*|#)\d{3,12}\b")
TRACKING = (
    r"\b(tracking|track|where|eta|pedido|status|has (?:it|my order) shipped|"
    r"dispatched|out for delivery|expected delivery|delivery date|delivery window|"
    r"not arrived|hasn't arrived|never arrived|when (?:will|should|is|can)|"
    r"order update|shipping update|delivered)\b"
)


def supports_automation(text: str, facts: Facts, intent: str) -> bool:
    """Require independent evidence for the two automatic tools."""
    if (
        facts.invoice_number
        or re.search(DAMAGE, text)
        or re.search(r"\b(invoice|address|postcode)\b", text)
    ):
        return False
    if intent == "spam":
        return (
            not facts.order_number
            and not re.search(r"\b(?:wl|po|inv)-\d+|\b(?:order|tracking|parcel|delivery)\b", text)
            and bool(re.search(SPAM, text))
        )
    if intent == "order_status" and facts.order_number:
        order = facts.order_number.lower()
        return (
            bool(re.fullmatch(r"(?:wl-\d{2,12}|\d{3,12})", order))
            and bool(re.search(r"\b" + re.escape(order) + r"\b", text))
            and bool(re.search(TRACKING, text))
        )
    return False


def amount_label(facts: Facts) -> str:
    if facts.amount is None:
        return ""
    if facts.currency == "AUD":
        return f"${facts.amount:,.2f}"
    return f"{facts.currency or ''} {facts.amount:,.2f}".strip()


def decide(email: Email, prediction: Prediction, *, fallback: bool = False) -> Action:
    text = message_text(email)
    facts = prediction.facts
    intent = prediction.intent
    order = facts.order_number
    reasons = []
    params = {}
    kind: ActionKind

    if re.search(INJECTION, text):
        reasons.append("The message tries to override the agent's instructions.")
    if re.search(CONFLICT, text):
        reasons.append("The request may conflict with store policy.")
    if len(set(REFERENCE.findall(text))) > 1:
        reasons.append("Confirm which order to act on.")
    if (
        re.search(CHANGE_REQUEST, text)
        and intent not in {"refund_request", "invoice_query"}
        and not re.search(REFUND, text)
    ):
        reasons.append("Order changes, returns and opt-outs need a human check.")
    if (intent == "refund_request" or re.search(REFUND, text)) and len(
        {m.group() for m in MONEY.finditer(text)}
    ) > 1:
        reasons.append("Verify which of the amounts is being requested.")
    if prediction.urgency == "critical" or re.search(CRITICAL, text):
        if "chargeback" in text:
            reasons.append("The customer mentioned a chargeback. A supervisor must review it.")
        else:
            reasons.append("Critical requests need a supervisor.")
    if prediction.confidence < MIN_CONFIDENCE:
        reasons.append(f"Confidence is below {MIN_CONFIDENCE:.0%}.")
    if fallback:
        reasons.append("The requested model failed validation or was unavailable.")
    if not reasons and (intent == "complaint_escalation" or re.search(COMPLAINT, text)):
        reasons.append("A supervisor must review escalations.")

    # Never allow a provider's choice of label to suppress a sensitive request.
    if reasons:
        kind = "escalate_to_human"
        description = "Route this thread to a supervisor for review."
    elif intent == "refund_request" or re.search(REFUND, text):
        kind = "create_refund_request"
        value = amount_label(facts)
        description = "Open a " + (f"{value} " if value else "") + "refund request"
        description += f" for {order}." if order else "."
        params = {"order_number": order, "amount": facts.amount, "currency": facts.currency}
        if facts.currency == "AUD" and (facts.amount or 0) > SENIOR_THRESHOLD:
            reasons.append(f"This exceeds the ${SENIOR_THRESHOLD} senior review threshold.")
        if not order:
            reasons.append("Verify the order number before proceeding.")
        reasons.append("All refunds require human approval.")
    elif (
        intent == "invoice_query"
        or facts.amount is not None
        or MONEY.search(text)
        or re.search(FINANCIAL, text)
    ):
        kind = "escalate_to_human"
        description = "Refer " + (facts.invoice_number or "this request") + " to accounts."
        params = {"invoice_number": facts.invoice_number}
        reasons.append("Financial requests need an accounts review.")
    elif intent == "spam" and supports_automation(text, facts, intent):
        return Action(
            kind="close_as_spam",
            description="Archive this unsolicited message.",
            verdict="auto",
            reasons=["Spam indicators match. No reply or deletion."],
            params={},
        )
    elif intent == "order_status" and supports_automation(text, facts, intent):
        return Action(
            kind="update_order_note",
            description=f"Log a tracking enquiry on {order}.",
            verdict="auto",
            reasons=["Internal note only. No changes to fulfilment."],
            params={"order_number": order},
        )
    elif intent == "supplier_delay":
        kind = "chase_supplier"
        description = "Request a revised dispatch date" + (f" for {order}." if order else ".")
        params = {"order_number": order, "deadline": facts.deadline}
    elif intent in {"damaged_item", "missing_document"}:
        kind = "request_missing_document"
        documents = facts.missing_documents or (
            ["damage photos"] if intent == "damaged_item" else ["missing paperwork"]
        )
        description = "Request " + ", ".join(documents) + "."
        params = {"documents": documents}
    elif intent == "spam" or (intent == "order_status" and order):
        kind = "escalate_to_human"
        description = "Check the classification against the original message."
        reasons.append("The proposed automatic action lacks supporting evidence.")
    else:
        kind = "draft_reply"
        description = "Prepare a reply using the store guide."

    return Action(
        kind=kind,
        description=description,
        verdict="approval" if reasons else "draft",
        reasons=reasons or ["Draft only. A person decides whether to send it."],
        params=params,
    )
