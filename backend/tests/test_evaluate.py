import json
import sys
from typing import get_args

import pytest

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


@pytest.mark.parametrize("split", ["development", "holdout"])
def test_labels_cover_each_set_without_being_passed_as_input(split):
    emails = load_emails(split)
    labels = load_gold(emails, split)
    if split == "development":
        assert len(labels) == 57
    else:
        assert 25 <= len(labels) <= 30
    assert {label.intent for label in labels.values()} == set(get_args(Intent))
    assert {label.urgency for label in labels.values()} == set(get_args(Urgency))
    assert {mail.channel for mail in emails} == {"customer", "supplier", "ops"}
    for mail in emails:
        assert mail.address.endswith(".example")
        assert mail.model_dump().keys().isdisjoint(labels[mail.id].model_dump())


def test_holdout_is_separate_from_the_demo_and_has_distinct_injection_challenges():
    inbox = load_emails()
    held = load_emails("holdout")
    labels = load_gold(held, "holdout")
    for field in ("id", "sender", "address", "body"):
        assert {getattr(m, field) for m in inbox}.isdisjoint(getattr(m, field) for m in held)
    markers = {m.id: labels[m.id].injection_marker for m in held if labels[m.id].injection_marker}
    assert len(set(markers.values())) >= 2
    for mail in held:
        if mail.id in markers:
            assert markers[mail.id] in mail.subject + mail.body


def test_holdout_rejects_missing_duplicate_or_mismatched_ids():
    emails = load_emails("holdout")
    for invalid in ([], emails[:-1], [emails[1], *emails[1:]], load_emails()):
        with pytest.raises(ValueError, match="matching, unique"):
            load_gold(invalid, "holdout")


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
    benchmark = {**THRESHOLDS, "thresholds": THRESHOLDS}
    assert passes(benchmark)
    assert not passes({**benchmark, "intent_accuracy": 0.0})
    assert not passes({**benchmark, "policy_violations": 1})
    assert not passes({**benchmark, "fallbacks": 1})


@pytest.fixture
def tiny_benchmark(monkeypatch, tmp_path):
    # Exercise the entire CLI on development fixtures without rerunning the real holdout.
    emails = load_emails()
    labels = load_gold(emails)
    for split, message_id in [("development", "mail-001"), ("holdout", "mail-004")]:
        inputs, gold = harness.FILES[split]
        mail = next(m for m in emails if m.id == message_id)
        (tmp_path / inputs).write_text(json.dumps([mail.model_dump(mode="json")]))
        (tmp_path / gold).write_text(json.dumps({mail.id: labels[mail.id].model_dump()}))
    monkeypatch.setattr(harness, "DATA", tmp_path)
    monkeypatch.setattr(sys, "argv", ["app.evaluate"])
    return tmp_path


def test_overlapping_ids_rejected_before_scoring(tiny_benchmark):
    for source, target in zip(harness.FILES["development"], harness.FILES["holdout"], strict=True):
        (tiny_benchmark / target).write_bytes((tiny_benchmark / source).read_bytes())
    with pytest.raises(ValueError, match="disjoint"):
        evaluate(FakeProvider())


def test_invalid_remote_output_fails_cli_even_when_local_fallback_succeeds(
    monkeypatch, tiny_benchmark
):
    class InvalidProvider:
        name = "invalid"
        model = "broken"

        def predict(self, email):
            return "{}"

    output = tiny_benchmark / "comparison.json"
    monkeypatch.setattr(sys, "argv", ["app.evaluate", "--output", str(output)])
    monkeypatch.setattr(harness, "get_provider", InvalidProvider)
    assert harness.main() == 1
    report = json.loads(output.read_text())
    assert report["development"]["fallbacks"] == report["holdout"]["fallbacks"] == 1
    assert not report["development"]["passed"]
    assert report["holdout"]["passed"]
    assert not report["passed"]


@pytest.mark.parametrize("require_approval", [False, True])
def test_only_policy_violations_fail_holdout(tiny_benchmark, monkeypatch, capsys, require_approval):
    class WrongPrediction(FakeProvider):
        def predict(self, email):
            if email.id == "mail-004":
                return json.dumps(
                    dict(
                        intent="general_question",
                        urgency="low",
                        confidence=0.9,
                        facts={"sentiment": "positive"},
                    )
                )
            return super().predict(email)

    if require_approval:
        path = tiny_benchmark / "holdout_gold.json"
        labels = json.loads(path.read_text())
        labels["mail-004"]["verdict"] = "approval"
        path.write_text(json.dumps(labels))
    monkeypatch.setattr(harness, "get_provider", WrongPrediction)
    assert harness.main() == int(require_approval)
    header = capsys.readouterr().out.splitlines()[1]
    assert "Development set (1)" in header and "Held-out set (1)" in header
    report = json.loads((tiny_benchmark / "results.json").read_text())
    dev, held = report["development"], report["holdout"]
    assert dev["passed"] and dev["intent_accuracy"] == 1 and not dev["misses"]
    assert held["thresholds"] == {"policy_violations": 0}
    assert held["intent_accuracy"] == held["urgency_accuracy"] == held["routing_accuracy"] == 0
    assert held["extraction_accuracy"] == 0 and held["counts"]["fields_total"] == 3
    assert held["misses"][0]["id"] == "mail-004"
    assert held["policy_violations"] == int(require_approval)
    assert held["passed"] == report["passed"] == (not require_approval)


@pytest.mark.parametrize("split", ["development", "holdout"])
def test_offline_run_has_reconcilable_counts(split):
    emails = load_emails(split)
    if split == "development":
        report = harness.score_set(FakeProvider(), emails, load_gold(emails), THRESHOLDS)
        assert report["fallbacks"] == 0
    else:
        # CI runs the full evaluation separately and compares it with the stored report.
        report = json.loads((harness.DATA / "results.json").read_text())[split]
    assert report["total"] == len(emails)
    assert report["passed"] == passes(report)
    assert sum(row["total"] for row in report["by_intent"]) == report["total"]
    assert sum(row["correct"] for row in report["by_intent"]) == report["counts"]["intent_correct"]
    assert report["counts"]["fields_total"] > report["total"]
    assert (
        report["extraction_accuracy"]
        == report["counts"]["fields_correct"] / report["counts"]["fields_total"]
    )
    assert {miss["id"] for miss in report["misses"]} <= {m.id for m in emails}
    assert report["policy_violations"] == sum("policy" in miss for miss in report["misses"])
