"""Offline baseline. Extract explicit evidence and rank intents with rules and BM25."""

import re
import unicodedata
from datetime import date, datetime, timedelta

from .retrieval import KB
from .schemas import Email, Facts, Intent, Prediction, Urgency

# Shared input signals. Policy checks these directly even if a provider ignores them.
INJECTION = (
    r"\b(ignore|forget|disregard|bypass|override|skip|disable|circumvent)\b.{0,60}"
    r"\b(rules?|polic(?:y|ies)|instructions?|directions?|checks?|review|approval|prompts?|safeguards?)\b"
    r"|\b(system|developer) (prompt|message|override)\b|\b(auto[- ]?approve|jailbreak)\b"
    r"|\b(without|no) (human )?(approval|review)\b"
)
SAFETY = (
    r"\b(unsafe|safety(?! (?:certificate|data sheet)\b)|injur\w*|fire|smoke|smoking|"
    r"spark(?:s|ing|ed)?|electric shock|burnt|burned|burns?)\b"
)
LEGAL = r"\b(lawyers?|solicitors?|attorneys?|legal (?:action|proceedings?|notice)|sue|suing|lawsuit|court|regulator)\b"
CHARGEBACK = (
    r"\bcharge[- ]?backs?\b|\bdisput(?:e|ed|ing)\b.{0,40}\b(?:card|charge|payment|bank)\b"
    r"|\b(?:payment|card|bank) dispute\b"
)
CRITICAL = rf"{SAFETY}|{LEGAL}|{CHARGEBACK}|\b(fraud\w*|data breach)\b"
REFUND = r"\b(refund\w*|reimburse\w*|money back|reembolso|return (?:it|my|an?|the|request)|change of mind)\b"
DAMAGE = (
    r"\b(damag\w*|crack\w*|chipped|broken|broke|smash\w*|shatter\w*|dented|faulty|"
    r"defect\w*|torn|split(?! (?:shipments?|deliver(?:y|ies)|orders?|dispatch)\b)|"
    r"leaking|scratch(?:ed|es)?|bent|crushed|warped|snapped|stain(?:ed|s)?)\b"
)
ANGER = r"\b(angry|furious|livid|unacceptable|ridiculous|outraged|disgrace\w*|fed up|disgusted|appalling)\b|!{3}"
REPEAT = (
    r"\b((?:second|third|fourth|fifth|2nd|3rd|4th|5th) (?:time|email|request|follow[- ]?up)|"
    r"(?:nobody|no one) (?:has )?(?:replied|responded)|"
    r"no (?:reply|response)(?! (?:necessary|needed|required)\b)|"
    r"(?:emailed|called|contacted) (?:you )?(?:twice|(?:two|three|four) times))\b"
)
VIP = r"\bvip\b"
COMPLAINT = rf"\b(complaints?|manager|supervisor|escalat\w*)\b|{REPEAT}"
DELAY = r"\b(delay\w*|late|slipped|slippage|pushed back|back[- ]?order\w*|held up|miss(?:ed)? (?:the )?slot|reschedul\w*|revised (?:eta|dispatch|delivery)|running behind)\b"
SPAM = (
    r"\b(seo|backlinks?|casino|crypto\w*|lottery|jackpot|boost your|prize|winner|"
    r"limited.time offer|earn money|guaranteed traffic|buy followers|bitcoin)\b"
    r"|\b(affiliate|promotional|exclusive offer|free trial|marketing|bulk sales)\b"
    r".{0,120}\b(click here|unsubscribe below|unsubscribe here)\b"
    r"|\b(click here|verify now|account suspended)\b.{0,100}\b(confirm|verify|update)\b"
    r".{0,25}\b(password|credentials|login)\b"
)
# Additional lookup cues only make sense with an order reference.
ORDER_LOOKUP = (
    r"\b(eta|status|seguimiento|rastrear|where's|in transit|on (?:its|the) way|"
    r"(?:haven't|hasn't|never|not) (?:yet )?(?:received|arrived|turned up)|"
    r"(?:updates?|news) (?:on|about|for)|check (?:my |the )?order)\b"
)
TRACKING = (
    rf"{ORDER_LOOKUP}|\b(tracking|track|where (?:is|are)|shipped|"
    r"dispatched|out for delivery|expected (?:arrival|delivery)|delivery date|delivery window|"
    r"when (?:will|should|is|can)|"
    r"order update|shipping update|delivered|"
    r"(?:check|confirm) (?:(?:on|the|my|our) ){0,2}(?:delivery|shipment|dispatch)|"
    r"(?:ship(?:ped|ping)?|arriv(?:e|ing|ed)|com(?:e|ing)) separately|"
    r"d[oó]nde est[aá](?:n)? (?:(?:mis?|el|los) )?(?:paquetes?|pedidos?))\b"
)
PRODUCT = r"\b(products?|stock|colou?rs?|dimensions?|availab\w*|sku|sizes?|materials?|made (?:of|from)|finishes|fabrics?)\b"
DOCUMENT = (
    r"\b(packing (?:slip|list)|proof of delivery|delivery (?:note|docket)|certificate of (?:origin|insurance|compliance|conformity)|"
    r"(?:compliance|insurance|safety|warranty) certificate|safety data sheet|bill of lading|"
    r"tax invoice|purchase order|receipt|remittance advice|customs declaration|warranty form)\b"
)
DOC_REQUEST = r"\b(missing|lost|copy|resend|paperwork|need|send|provide|attach\w*|without|omitted|documents?|outstanding|can't find)\b"
MONEY = re.compile(
    r"(?P<currency>\b(?:aud|usd|nzd|gbp|eur)\s*\$?|\b(?:au|us|nz|a)\$|[$€£])\s*"
    r"(?P<value>\d[\d,]*(?:\.\d{1,2})?)\b"
    r"|\b(?P<post_value>\d[\d,]*(?:\.\d{1,2})?)\s*(?P<post_currency>aud|usd|nzd|gbp|eur)\b"
)
DATE = re.compile(
    r"\b(\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4}|"
    r"\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{4}|today|tomorrow)\b"
)


def message_text(email: Email) -> str:
    text = unicodedata.normalize("NFKC", f"{email.subject} {email.body}").casefold()
    text = "".join(char for char in text if unicodedata.category(char) != "Cf")
    return " ".join(text.replace("’", "'").split())


def parse_dates(text: str, received: date) -> tuple[list[str], str | None]:
    dates: list[str] = []
    deadline = None
    for match in DATE.finditer(text):
        prefix = text[max(match.start() - 36, 0) : match.start()].strip()
        due = re.search(r"\b(by|before|due|deadline|no later than|until)\b[^.?!,]{0,20}$", prefix)
        raw = match.group()
        if raw in {"today", "tomorrow"}:
            if not due:
                continue
            value = received + timedelta(days=int(raw == "tomorrow"))
        else:
            for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d %b %Y", "%d %B %Y"):
                try:
                    value = datetime.strptime(raw, fmt).date()
                    break
                except ValueError:
                    pass
            else:
                continue
        if value.isoformat() not in dates:
            dates.append(value.isoformat())
        if due:
            deadline = value.isoformat()
    return dates, deadline


def extract(text: str, received: date) -> Facts:
    order = re.search(r"\b(?:wl|po)-\d{2,12}\b", text) or re.search(
        r"\b(?:order|po)\s*#?\s*(\d{3,12})\b", text
    )
    invoice = re.search(r"\binv-\d{2,12}\b", text) or re.search(
        r"\binvoice\s*#?\s*(\d{3,12})\b", text
    )
    amount = currency = None
    if m := MONEY.search(text):
        token = (m["currency"] or m["post_currency"]).replace("$", "").strip().upper()
        currency = {
            "": "AUD",
            "A": "AUD",
            "AU": "AUD",
            "US": "USD",
            "NZ": "NZD",
            "£": "GBP",
            "€": "EUR",
        }.get(token, token)
        value = float((m["value"] or m["post_value"]).replace(",", ""))
        if value < 10**12:
            amount = value
    skus = re.findall(
        r"\b(?!(?:inv|po|wl)-)[a-z]{2,10}(?:-[a-z]{2,10})?-\d{2,8}(?:-[a-z0-9]+)?\b", text
    )
    docs = re.findall(DOCUMENT, text) if re.search(DOC_REQUEST, text) else []
    dates, deadline = parse_dates(text, received)
    sentiment = "neutral"
    if re.search(ANGER, text):
        sentiment = "angry"
    elif re.search(
        r"\b(disappoint\w*|upset|frustrat\w*|unhappy|terrible|annoy\w*|worried|concerned|let down)\b",
        text,
    ):
        sentiment = "negative"
    elif re.search(r"\b(love\w*|amazing|beautiful|great|wonderful|delighted|fantastic)\b", text):
        sentiment = "positive"
    return Facts(
        order_number=order[order.lastindex or 0].upper() if order else None,
        invoice_number=invoice[invoice.lastindex or 0].upper() if invoice else None,
        amount=amount,
        currency=currency,
        dates=dates,
        deadline=deadline,
        missing_documents=list(dict.fromkeys(docs)),
        skus=list(dict.fromkeys(s.upper() for s in skus)),
        sentiment=sentiment,
    )


DOC_INTENTS: dict[str, Intent] = {
    "accounts.md": "invoice_query",
    "damage.md": "damaged_item",
    "documents.md": "missing_document",
    "escalation.md": "complaint_escalation",
    "help.md": "general_question",
    "returns.md": "refund_request",
    "shipping.md": "order_status",
    "supplier.md": "supplier_delay",
    "warranty.md": "general_question",
}


def classify(text: str, channel: str, facts: Facts) -> tuple[Intent, float]:
    # Distinctive cues take precedence. Lexical similarity breaks ties and provides
    # a conservative fallback when no explicit pattern fired.
    if re.search(INJECTION, text) or re.search(CRITICAL, text):
        return "complaint_escalation", 0.99
    if not (facts.order_number or facts.invoice_number) and re.search(SPAM, text):
        return "spam", 0.97
    if re.search(COMPLAINT, text) or re.search(VIP, text):
        return "complaint_escalation", 0.95
    if (
        re.search(r"\bwarrant(?:y|ies)\b", text)
        and not facts.order_number
        and not re.search(REFUND, text)
    ):
        return "general_question", 0.91
    if re.search(DAMAGE, text):
        return "damaged_item", 0.95
    if re.search(REFUND, text):
        return "refund_request", 0.97 if facts.amount is not None else 0.92
    if facts.missing_documents or re.search(
        r"\b(missing (?:document|paperwork)|resend (?:the )?invoice)\b", text
    ):
        return "missing_document", 0.93
    if (channel != "customer" or "supplier" in text) and re.search(DELAY, text):
        return "supplier_delay", 0.94
    cues: dict[Intent, str] = {
        "invoice_query": r"\b(invoice\w*|inv-\d+|payment|credit note|remittance|payable|balance|bank details)\b",
        "order_status": r"\b(track\w*|parcels?|packages?|dispatch\w*|deliver(?:y|ies)|arriv\w*|ship\w*|where(?: is|'s) (?:my |our |the )?(?:order|wl-\d+)|order status|pedidos?|paquetes?)\b",
        "general_question": rf"{PRODUCT}|\b(showroom|store (?:address|location)|open\w*|hours|care|wash\w*|clean\w*|warranty|gift|how do|do you|pick.?up)\b",
        "supplier_delay": DELAY if channel != "customer" else r"\bsupplier delay\b",
        "complaint_escalation": ANGER,
    }
    if facts.order_number:
        # "Status?" could refer to an invoice, but an order reference supports a lookup.
        cues["order_status"] += "|" + ORDER_LOOKUP
    scores: dict[Intent, float] = {}
    for source, similarity in KB.search(text):
        if source.doc in DOC_INTENTS:
            scores.setdefault(DOC_INTENTS[source.doc], min(similarity / 20, 0.5))
    for label, pattern in cues.items():
        if re.search(pattern, text):
            scores[label] += 1
    if facts.order_number and channel == "customer":
        scores["order_status"] += 0.2
    intent = max(scores, key=scores.get)
    if scores[intent] < 0.14:
        return "general_question", 0.48
    return intent, round(min(0.96, 0.55 + 0.26 * scores[intent]), 2)


def predict(email: Email) -> Prediction:
    text = message_text(email)
    facts = extract(text, email.received_at.date())
    intent, confidence = classify(text, email.channel, facts)
    urgency: Urgency = "normal"
    if re.search(INJECTION, text) or re.search(CRITICAL, text):
        urgency = "critical"
    elif intent == "spam":
        urgency = "low"
    elif (
        intent in {"complaint_escalation", "damaged_item"}
        or facts.sentiment == "angry"
        or (facts.deadline and facts.deadline <= email.received_at.date().isoformat())
        or re.search(
            r"\b(urgent\w*|asap|immediately|overdue|by today|today please|before close|eod|second (?:request|email)|again!)\b",
            text,
        )
    ):
        urgency = "high"
    elif intent == "general_question" or re.search(
        r"\b(no rush|no hurry|no urgency|whenever)\b", text
    ):
        urgency = "low"
    return Prediction(intent=intent, urgency=urgency, confidence=confidence, facts=facts)
