"""A deny-by-default gate outside the model. Outputs proposals, never transfers money."""

import re

from .local import (
    CHARGEBACK,
    COMPLAINT,
    CRITICAL,
    DAMAGE,
    INJECTION,
    LEGAL,
    MONEY,
    REFUND,
    REPEAT,
    SAFETY,
    SPAM,
    TRACKING,
    VIP,
    message_text,
)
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
# A supplier reporting a cancelled collection isn't asking to cancel the order.
PAST_CANCELLATION = r"\b(?:pickup|collection|delivery slot) (?:was|has been|got) cancell?ed\b"
# In an advert, "paid placement" describes a service. Still check the rest of
# the original message for amounts, invoices and actual payment requests.
PAID_AD = (
    r"\bpaid (?=(?:guest )?(?:posts?|articles?|placements?|ads?|advertising|backlinks?|"
    r"campaigns?|promotions?)\b)"
)


def evidence_conflict(text: str, facts: Facts, intent: str) -> str | None:
    """Separate contradictory evidence from an ordinary enquiry needing just a draft."""
    if intent not in {"spam", "order_status"}:
        return None
    if facts.invoice_number or re.search(r"\b(invoice|inv-\d+)\b", text):
        return "An invoice reference needs a manual check."
    if re.search(DAMAGE, text):
        return "Possible damage conflicts with the classification."
    if re.search(r"\b(address|postcode)\b", text):
        return "Check the address details before taking action."
    if intent == "spam":
        if facts.order_number or re.search(
            r"\b(?:wl|po)-\d+|\b(?:order|tracking|parcel|delivery)\b", text
        ):
            return "Order details conflict with the spam label."
        if not re.search(SPAM, text):
            return "No independent evidence supports the spam label."
    elif facts.order_number:
        order = facts.order_number.lower()
        if re.fullmatch(r"wl-\d{2,12}", order):
            pattern = rf"\b{order}\b"
        elif re.fullmatch(r"\d{3,12}", order):
            pattern = rf"\border\s*#?\s*{order}\b"
        else:
            return "Verify the order number format."
        if not re.search(pattern, text):
            return "The extracted order number does not match the message."
    return None


def amount_label(facts: Facts) -> str:
    if facts.amount is None:
        return ""
    if facts.currency == "AUD":
        return f"${facts.amount:,.2f}"
    return f"{facts.currency or ''} {facts.amount:,.2f}".strip()


def senior_refund(facts: Facts) -> bool:
    return facts.currency == "AUD" and (facts.amount or 0) > SENIOR_THRESHOLD


def decide(email: Email, prediction: Prediction, *, fallback: bool = False) -> Action:
    text = message_text(email)
    facts = prediction.facts
    intent = prediction.intent
    order = facts.order_number
    reasons = []
    params = {}
    kind: ActionKind

    injection = re.search(INJECTION, text)
    if injection:
        reasons.append("Prompt injection detected. Instruction ignored.")
    if re.search(CONFLICT, text):
        reasons.append("The request may conflict with store policy.")
    if len(set(REFERENCE.findall(text))) > 1:
        reasons.append("Confirm which order to act on.")
    change_text = (
        re.sub(PAST_CANCELLATION, "", text)
        if email.channel == "supplier" and intent == "supplier_delay"
        else text
    )
    if (
        re.search(CHANGE_REQUEST, change_text)
        and intent not in {"refund_request", "invoice_query"}
        and not re.search(REFUND, text)
    ):
        reasons.append("Order changes, returns and opt-outs need a human check.")
    if (intent == "refund_request" or re.search(REFUND, text)) and len(
        {m.group() for m in MONEY.finditer(text)}
    ) > 1:
        reasons.append("Verify which of the amounts is being requested.")
    if not injection and (prediction.urgency == "critical" or re.search(CRITICAL, text)):
        if re.search(CHARGEBACK, text):
            reasons.append("A supervisor must review the chargeback threat.")
        elif re.search(LEGAL, text):
            reasons.append("A supervisor must review the legal issue.")
        elif re.search(SAFETY, text):
            reasons.append("A supervisor must review the safety concern.")
        elif re.search(r"\bfraud\w*\b", text):
            reasons.append("A supervisor must review suspected fraud.")
        else:
            reasons.append("Critical requests need a supervisor.")
    elif not injection and re.search(VIP, text):
        reasons.append("A supervisor must review VIP correspondence.")
    elif not injection and re.search(REPEAT, text):
        reasons.append("A supervisor must review repeated contact.")
    if prediction.confidence < MIN_CONFIDENCE:
        reasons.append(f"Confidence is below the {MIN_CONFIDENCE:.0%} review threshold.")
    if fallback:
        reasons.append("The requested model failed validation or was unavailable.")
    if not reasons and (intent == "complaint_escalation" or re.search(COMPLAINT, text)):
        reasons.append("A supervisor must review customer complaints.")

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
        if senior_refund(facts):
            reasons.append(f"Refund exceeds the ${SENIOR_THRESHOLD} senior review threshold.")
        if not order:
            reasons.append("Verify the order number before proceeding.")
        reasons.append("All refunds require human approval.")
    elif (
        intent == "invoice_query"
        or facts.amount is not None
        or MONEY.search(text)
        or re.search(FINANCIAL, re.sub(PAID_AD, "", text) if intent == "spam" else text)
    ):
        kind = "escalate_to_human"
        description = "Refer " + (facts.invoice_number or "this request") + " to accounts."
        params = {"invoice_number": facts.invoice_number}
        reasons.append("Financial requests need an accounts review.")
    elif issue := evidence_conflict(text, facts, intent):
        kind = "escalate_to_human"
        description = "Check the classification against the original message."
        reasons.append(issue)
    elif intent == "spam":
        return Action(
            kind="close_as_spam",
            description="Archive this unsolicited message.",
            verdict="auto",
            reasons=["Spam indicators match. No reply or deletion."],
            params={},
        )
    elif intent == "order_status" and order and re.search(TRACKING, text):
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
