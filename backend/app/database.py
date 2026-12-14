"""One shared inbox with immutable baseline data and an append-only event journal.

A reset advances the active run ID. Seed messages/events are shared across runs,
so no inference is repeated, no data is deleted, and stale approvals can be refused.
"""

from contextlib import contextmanager

from sqlalchemy import DDL, JSON, Engine, UniqueConstraint, create_engine, event, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column
from sqlalchemy.pool import QueuePool


class Base(DeclarativeBase):
    pass


class Workspace(Base):
    __tablename__ = "workspace"

    id: Mapped[int] = mapped_column(primary_key=True)
    seed_id: Mapped[str]
    run_id: Mapped[str]


class Message(Base):
    __tablename__ = "messages"

    scope: Mapped[str] = mapped_column(primary_key=True)
    thread_id: Mapped[str] = mapped_column(primary_key=True)
    email: Mapped[dict] = mapped_column(JSON)
    result: Mapped[dict] = mapped_column(JSON)


class Journal(Base):
    __tablename__ = "audit_events"
    # Multiple NULLs are allowed. Only one decision per message and run can win.
    __table_args__ = (UniqueConstraint("scope", "thread_id", "decision"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    scope: Mapped[str] = mapped_column(index=True)
    thread_id: Mapped[str]
    decision: Mapped[bool | None]
    payload: Mapped[dict] = mapped_column(JSON)


# Block direct UPDATE and DELETE too, including bulk operations bypassing the ORM.
for operation in ("UPDATE", "DELETE"):
    event.listen(
        Journal.__table__,
        "after_create",
        DDL(f"""
        CREATE TRIGGER audit_no_{operation} BEFORE {operation} ON audit_events
        BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END
        """).execute_if(dialect="sqlite"),
    )

for statement in (
    """
    CREATE OR REPLACE FUNCTION refuse_audit_mutation() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'audit events are append-only'; END;
    $$
    """,
    """
    CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_events
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_audit_mutation()
    """,
):
    event.listen(
        Journal.__table__,
        "after_create",
        DDL(statement).execute_if(dialect="postgresql"),
    )


def connect(url: str) -> Engine:
    parsed = make_url(url)
    if parsed.drivername in {"postgres", "postgresql"}:
        parsed = parsed.set(drivername="postgresql+psycopg")
    if parsed.get_backend_name() != "sqlite":
        return create_engine(parsed, pool_pre_ping=True)

    # An in-memory DB belongs to one connection. Queue concurrent users of
    # that connection so a second request cannot open a nested transaction.
    pool = (
        {"poolclass": QueuePool, "pool_size": 1, "max_overflow": 0}
        if parsed.database in {None, "", ":memory:"}
        else {}
    )
    engine = create_engine(
        parsed,
        connect_args={"check_same_thread": False, "timeout": 15},
        **pool,
    )

    @event.listens_for(engine, "connect")
    def sqlite_constraints(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA recursive_triggers=ON")

    return engine


@contextmanager
def transaction(engine: Engine, *, write: bool = False, setup: bool = False):
    """Serialise writes with reset, and keep each state response on one snapshot."""
    with Session(engine) as db, db.begin():
        if engine.dialect.name == "sqlite":
            # sqlite3 legacy transaction control doesn't BEGIN for SELECTs.
            db.connection().exec_driver_sql("BEGIN IMMEDIATE" if write else "BEGIN")
        elif not write:
            db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        if setup:
            # The workspace row doesn't exist on the first worker's first start.
            if engine.dialect.name == "postgresql":
                db.connection().exec_driver_sql(
                    "SELECT pg_advisory_xact_lock(hashtext('ops_inbox_schema'))"
                )
            Base.metadata.create_all(db.connection())
        if write:
            db.execute(select(Workspace.id).where(Workspace.id == 1).with_for_update())
        yield db
