"""Offline integration tests against real SQLite transactions and FastAPI endpoints."""

import json
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.database import Journal, connect
from app.export_demo import snapshot
from app.main import create_app
from app.providers import FakeProvider
from app.schemas import Result
from app.service import DATA, ready_to_send

DECIDE = "/api/threads/mail-001/decision"


@pytest.fixture(autouse=True)
def local(monkeypatch):
    monkeypatch.delenv("READ_ONLY", raising=False)
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    monkeypatch.setenv("DEMO_MODE", "true")


@pytest.fixture
def url(tmp_path):
    return f"sqlite:///{tmp_path / 'inbox.db'}"


@pytest.fixture
def client(url):
    with TestClient(create_app(database_url=url)) as api:
        yield api


@pytest.fixture
def state(client):
    return client.get("/api/state").raise_for_status().json()


def test_seeded_inbox_and_step_journal(client, state):
    assert client.get("/health").json() == {"status": "ok"}
    assert state["evals"] == json.loads((DATA / "results.json").read_text())
    assert {t["email"]["id"] for t in state["threads"]} == {
        m["id"] for m in json.loads((DATA / "inbox.json").read_text())
    }
    assert {thread["status"] for thread in state["threads"]} == {
        "auto_resolved",
        "approved",
        "rejected",
        "escalated",
        "awaiting_approval",
        "drafted",
    }
    thread = state["threads"][0]
    assert thread["email"]["id"] == "mail-001"
    assert thread["status"] == "awaiting_approval"
    audit = [e for e in reversed(state["audit"]) if e["thread_id"] == thread["email"]["id"]]
    assert audit[0]["name"] == "Message received"
    assert [e["name"] for e in audit[1:]] == [s["name"] for s in thread["result"]["steps"]]
    for event, step in zip(audit[1:], thread["result"]["steps"], strict=True):
        assert {"provider", "model", "prompt_version"} <= event["metadata"].keys()
        assert event["metadata"]["duration_ms"] == step["metadata"]["duration_ms"] >= 0
    automatic = {
        e["metadata"]["tool"]
        for e in state["audit"]
        if e["name"] == "Action applied" and e["metadata"]["verdict"] == "auto"
    }
    assert automatic == {"close_as_spam", "update_order_note"}


def test_review_approves_once(client, state):
    request = {"run_id": state["run_id"], "choice": "approve", "reason": "Checked return."}
    after = client.post(DECIDE, json=request).raise_for_status().json()
    assert after["threads"][0]["status"] == "approved"
    applied, approved = after["audit"][:2]
    assert approved["actor"] == "human" and approved["detail"] == "Checked return."
    assert applied["metadata"]["tool"] == "create_refund_request"
    assert after["audit"][2:] == state["audit"]
    assert client.post(DECIDE, json=request).status_code == 409
    assert client.get("/api/state").json() == after


def test_review_edit_preserves_original_and_locked_parameters(client, state):
    result = state["threads"][0]["result"]
    draft = result["draft"] + "\nPlease keep the wrapping."
    request = {
        "run_id": state["run_id"],
        "choice": "edit",
        "draft": draft,
        "description": "Open the request and check the packaging first.",
    }
    after = client.post(DECIDE, json=request).raise_for_status().json()
    thread = after["threads"][0]
    assert thread["result"] == result
    assert thread["decision"]["draft"] == draft
    assert thread["status"] == "approved"
    applied, edited = after["audit"][:2]
    assert applied["metadata"]["params"] == result["actions"][0]["params"]
    assert applied["detail"] == request["description"]
    assert edited["metadata"]["decision"] == thread["decision"]


def test_review_rejects_without_applying_tool(client, state):
    request = {"run_id": state["run_id"], "choice": "reject", "reason": "Need delivery proof."}
    after = client.post(DECIDE, json=request).raise_for_status().json()
    assert after["threads"][0]["status"] == "rejected"
    assert after["audit"][0]["detail"] == "Need delivery proof."
    assert after["audit"][1:] == state["audit"]


def test_invalid_reviews_are_atomic(client, state):
    for request in [
        {"choice": "reject", "reason": "  "},
        {"choice": "edit"},
        {"choice": "edit", "description": "Transfer $2,500 now"},
        {"choice": "edit", "description": "Return USD 249."},
        {"choice": "edit", "draft": "Missing policy."},
        {"choice": "edit", "draft": "Invented policy [fake.md#one]"},
        {"choice": "approve", "params": {"amount": 0}},
        {"choice": "approve", "description": "Changing terms."},
    ]:
        response = client.post(DECIDE, json={**request, "run_id": state["run_id"]})
        assert response.status_code == 422, request
    request = {"run_id": state["run_id"], "choice": "approve"}
    assert client.post(DECIDE.replace("mail-001", "missing"), json=request).status_code == 404
    closed = next(t for t in state["threads"] if t["status"] == "auto_resolved")
    path = DECIDE.replace("mail-001", closed["email"]["id"])
    assert client.post(path, json=request).status_code == 409
    assert client.get("/api/state").json() == state


def test_concurrent_reviews_do_not_duplicate_actions(client, state):
    request = {"run_id": state["run_id"], "choice": "approve"}
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.post(DECIDE, json=request), range(2)))
    assert sorted(r.status_code for r in responses) == [200, 409]
    assert len(client.get("/api/state").json()["audit"]) == len(state["audit"]) + 2


def test_simulated_send_uses_only_the_stored_draft_once(client, state):
    draft = next(t for t in state["threads"] if t["status"] == "drafted")
    email_id = draft["email"]["id"]
    url = f"/api/threads/{email_id}/send"
    request = {"run_id": state["run_id"]}
    assert client.post(url, json={**request, "draft": "Replace the draft."}).status_code == 422
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.post(url, json=request), range(2)))
    assert sorted(r.status_code for r in responses) == [200, 409]
    after = client.get("/api/state").json()
    thread = next(t for t in after["threads"] if t["email"]["id"] == email_id)
    assert thread["status"] == "approved"
    assert thread["decision"]["choice"] == "approve"
    assert thread["result"] == draft["result"]
    sent, approved = after["audit"][:2]
    assert approved["actor"] == "human" and approved["name"] == "Draft approved"
    assert approved["metadata"]["original_action"] == draft["result"]["actions"][0]
    assert sent["actor"] == "system" and sent["name"] == "Simulated send"
    assert sent["metadata"] == {
        "tool": "send_reply",
        "params": {"draft": draft["result"]["draft"]},
        "verdict": "draft",
        "simulated": True,
    }
    assert after["audit"][2:] == state["audit"]
    reset = client.post("/api/reset").raise_for_status().json()
    assert client.post(url, json=request).status_code == 409
    assert client.get("/api/state").json() == reset


def test_send_cannot_bypass_review_or_reopen_closed_threads(client, state):
    for status in ["escalated", "awaiting_approval", "auto_resolved", "approved", "rejected"]:
        thread = next(t for t in state["threads"] if t["status"] == status)
        url = f"/api/threads/{thread['email']['id']}/send"
        assert client.post(url, json={"run_id": state["run_id"]}).status_code == 409
    assert client.get("/api/state").json() == state


def test_send_requires_one_eligible_action_and_nonblank_text(state):
    draft = next(t for t in state["threads"] if t["status"] == "drafted")
    result = Result.model_validate(draft["result"])
    assert ready_to_send(result)
    assert not ready_to_send(result.model_copy(update={"draft": "  "}))
    refund = result.actions[0].model_copy(update={"kind": "create_refund_request"})
    assert not ready_to_send(result.model_copy(update={"actions": [refund]}))
    approval = refund.model_copy(update={"verdict": "approval"})
    assert not ready_to_send(result.model_copy(update={"actions": [*result.actions, approval]}))


def test_reset_retains_history_and_prevents_stale_approvals(client, state):
    request = {"run_id": state["run_id"], "choice": "approve"}
    client.post(DECIDE, json=request).raise_for_status()
    reset = client.post("/api/reset").raise_for_status().json()
    assert reset["threads"] == state["threads"]
    assert reset["run_id"] != state["run_id"]
    assert reset["audit"][0]["name"] == "Demo reset"
    assert client.post(DECIDE, json=request).status_code == 409
    with client.app.state.engine.connect() as db:
        history = db.scalars(select(Journal.payload).where(Journal.scope == state["run_id"])).all()
    assert {e["name"] for e in history} == {"Action applied", "Action approved"}


@pytest.mark.parametrize(
    "statement",
    [
        "DELETE FROM audit_events",
        "UPDATE audit_events SET payload = '{}'",
        "INSERT OR REPLACE INTO audit_events SELECT * FROM audit_events LIMIT 1",
    ],
)
def test_journal_refuses_sql_mutation(client, statement):
    with client.app.state.engine.begin() as db, pytest.raises(IntegrityError, match="append-only"):
        db.exec_driver_sql(statement)


def test_custom_intake_is_scoped_and_idempotent(client, state):
    email = dict(state["threads"][0]["email"], id="custom", received_at="2027-01-09T15:44:00+11:00")
    result = client.post("/api/threads", json=email).raise_for_status().json()
    assert result["threads"][0]["email"] == email
    assert result["threads"][0]["status"] == "awaiting_approval"
    assert all(s["metadata"]["duration_ms"] >= 0 for s in result["threads"][0]["result"]["steps"])
    assert client.post("/api/threads", json=email).status_code == 409
    assert client.post("/api/threads", json={**email, "id": "a/b"}).status_code == 422
    assert client.post("/api/reset").json()["threads"] == state["threads"]


def test_restart_reuses_processed_inbox_without_model_calls(url):
    with TestClient(create_app(database_url=url)) as api:
        state = api.get("/api/state").json()
        after = api.post(DECIDE, json={"run_id": state["run_id"], "choice": "approve"}).json()
    provider = FakeProvider()
    provider.predict = lambda _: pytest.fail("Unexpected model call")
    with TestClient(create_app(database_url=url, provider=provider)) as api:
        assert api.get("/api/state").json() == after
        assert api.post("/api/reset").json()["threads"] == state["threads"]


def test_explicit_seed_version_reprocesses_without_key_material(url, monkeypatch):
    monkeypatch.setenv("SEED_VERSION", "first")
    with TestClient(create_app(database_url=url)) as api:
        initial = api.get("/api/state").json()
    monkeypatch.setenv("SEED_VERSION", "retry")
    provider = FakeProvider()
    with TestClient(create_app(database_url=url, provider=provider)) as api:
        after = api.get("/api/state").json()
        assert initial["run_id"] != after["run_id"]
        # Re-running inference varies only the measured durations.
        for data in (initial, after):
            for thread in data["threads"]:
                for step in thread["result"]["steps"]:
                    assert step["metadata"].pop("duration_ms") >= 0
        assert after["threads"] == initial["threads"]
        assert min(e["id"] for e in after["audit"]) > max(e["id"] for e in initial["audit"])


def test_no_paid_model_calls_on_intake_or_reset(url):
    class ExternalProvider:
        name = "external"
        model = "fixture"
        predict = FakeProvider().predict

    provider = ExternalProvider()
    with TestClient(create_app(database_url=url, provider=provider)) as api:
        provider.predict = lambda _: pytest.fail("Unexpected model call")
        state = api.get("/api/state").json()
        assert all(t["decision"] is None for t in state["threads"])
        assert api.post("/api/threads", json=state["threads"][0]["email"]).status_code == 403
        api.post("/api/reset").raise_for_status()


def test_browser_origin_check_and_read_only_mode(monkeypatch, client, url):
    assert client.post("/api/reset", headers={"Origin": "https://other.example"}).status_code == 403
    origin = "http://localhost:3000"
    response = client.post("/api/reset", headers={"Origin": origin})
    assert response.headers["access-control-allow-origin"] == origin
    monkeypatch.setenv("READ_ONLY", "true")
    with TestClient(create_app(database_url=url)) as view:
        assert view.get("/api/state").json()["read_only"]
        for path in ["/api/reset", "/api/threads", DECIDE, "/api/threads/mail-002/send"]:
            assert view.post(path).status_code == 403


def test_offline_snapshot_repeatable_even_with_live_key(monkeypatch):
    monkeypatch.delenv("DEMO_MODE")
    monkeypatch.setenv("OPENAI_API_KEY", "never-used")
    data = snapshot()
    assert data == snapshot()
    assert all(t["result"]["provider"] == "fake" for t in json.loads(data)["threads"])


def test_database_url_selects_psycopg3():
    for scheme in ("postgres", "postgresql"):
        engine = connect(f"{scheme}://localhost/inbox")
        assert engine.url.drivername == "postgresql+psycopg"
        engine.dispose()


def test_parallel_reads_share_in_memory_database():
    with TestClient(create_app(database_url="sqlite://")) as api, ThreadPoolExecutor(4) as pool:
        responses = list(pool.map(lambda _: api.get("/api/state"), range(6)))
        states = [response.raise_for_status().json() for response in responses]
        assert all(state == states[0] for state in states)
