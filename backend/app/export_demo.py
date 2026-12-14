"""Generate an offline snapshot using the same pipeline and projections as the API."""

from pathlib import Path

from .database import Workspace, connect, transaction
from .providers import FakeProvider
from .seed import initialise
from .service import state


def snapshot() -> str:
    engine = connect("sqlite://")
    try:
        # Keep portable snapshots byte-reproducible. The seed's simulated audit
        # timestamps remain available, but only API runs measure step durations.
        initialise(engine, FakeProvider(), run_id="offline", timed=False)
        with transaction(engine) as db:
            data = state(db, db.get(Workspace, 1), read_only=False)
            return data.model_dump_json()
    finally:
        engine.dispose()


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[2] / "frontend" / "public" / "demo.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(snapshot() + "\n", encoding="utf-8")
    print(f"Wrote {target}")
