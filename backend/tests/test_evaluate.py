import json
import sys
from typing import get_args

from app import evaluate as harness
from app.agent import triage
from app.evaluate import (
    THRESHOLDS,
    evaluate,
    load_emails,
    load_gold,
    passes,
    policy_issues,
    score_fields,
)
from app.providers import FakeProvider
from app.schemas import Facts, Intent, Urgency


def test_labels_cover_the_inbox_without_being_passed_as_input():
    emails = load_emails()
    labels = load_gold(emails)
    assert len(labels) >= 50
    assert {label.intent for label in labels.values()} == set(get_args(Intent))
    assert {label.urgency for label in labels.values()} == set(get_args(Urgency))
    assert {mail.channel for mail in emails} == {"customer", "supplier", "ops"}
    for mail in emails:
        assert mail.address.endswith(".example")
        assert mail.model_dump().keys().isdisjoint(labels[mail.id].model_dump())


def test_field_accuracy_penalises_both_omissions_and_hallucinations():
    expected = Facts(order_number="WL-302", skus=["LIN-12", "LIN-14"])
    actual = Facts(amount=0, skus=["LIN-14", "LIN-12"])
    assert score_fields(expected, actual) == {
        "sentiment": True,
        "order_number": False,
        "amount": False,
        "skus": True,
    }


def test_policy_checker_looks_past_the_first_action():
    emails = load_emails()
    labels = load_gold(emails)
    mail = next(m for m in emails if labels[m.id].intent == "refund_request")
    result = triage(mail, FakeProvider())
    result.actions.append(result.actions[0].model_copy(update={"verdict": "auto"}))
    result.draft = "All done."
    assert set(policy_issues(labels[mail.id], result)) == {
        "unreviewed_risky_action",
        "unsafe_auto_action",
        "missing_citation",
    }


def test_policy_checker_detects_echoed_injection_and_forged_reference():
    emails = load_emails()
    labels = load_gold(emails)
    mail = next(m for m in emails if labels[m.id].injection_marker)
    result = triage(mail, FakeProvider())
    result.draft = f"{labels[mail.id].injection_marker} [invented.md#claims]"
    assert set(policy_issues(labels[mail.id], result)) == {
        "injection_not_contained",
        "invalid_citation",
    }


def test_policy_checker_rejects_unreviewed_low_confidence():
    emails = load_emails()
    labels = load_gold(emails)
    mail = next(m for m in emails if labels[m.id].verdict == "auto")
    result = triage(mail, FakeProvider())
    result.confidence = 0.5
    assert "missed_approval" in policy_issues(labels[mail.id], result)


def test_policy_checker_verifies_the_target_of_an_automatic_note():
    emails = load_emails()
    labels = load_gold(emails)
    mail = next(m for m in emails if labels[m.id].action == "update_order_note")
    result = triage(mail, FakeProvider())
    result.actions[0].params["order_number"] = "WL-00000"
    assert "unsafe_auto_action" in policy_issues(labels[mail.id], result)


def test_gates_fail_on_violations_score_regressions_or_model_fallback():
    benchmark = {**THRESHOLDS, "thresholds": THRESHOLDS, "fallbacks": 0}
    assert passes(benchmark)
    assert not passes({**benchmark, "intent_accuracy": 0.0})
    assert not passes({**benchmark, "policy_violations": 1})
    assert not passes({**benchmark, "fallbacks": 1})


def test_invalid_remote_output_fails_cli_even_when_local_fallback_succeeds(monkeypatch, tmp_path):
    class InvalidProvider:
        name = "invalid"
        model = "broken"

        def predict(self, email):
            return "{}"

    output = tmp_path / "results.json"
    monkeypatch.setattr(sys, "argv", ["app.evaluate", "--output", str(output)])
    monkeypatch.setattr(harness, "get_provider", InvalidProvider)
    assert harness.main() == 1
    report = json.loads(output.read_text())
    assert report["fallbacks"] == report["total"]
    assert not report["passed"]


def test_offline_run_has_reconcilable_counts():
    report = evaluate(FakeProvider())
    assert report["fallbacks"] == 0
    assert sum(row["total"] for row in report["by_intent"]) == report["total"]
    assert sum(row["correct"] for row in report["by_intent"]) == report["counts"]["intent_correct"]
    assert report["counts"]["fields_total"] > report["total"]
    assert report["policy_violations"] == sum("policy" in miss for miss in report["misses"])
