import warnings
from typing import Iterator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.schema import CreateIndex, CreateTable

from config import DATABASE_URL


def _build_engine():
    url = make_url(DATABASE_URL)

    if url.get_backend_name() == "sqlite":
        # SQLite has no native Decimal type; SQLAlchemy warns about it. Amounts have 2 decimal
        # places and are converted back to Decimal on read, so the warning is noise.
        warnings.filterwarnings("ignore", message=".*does not support Decimal objects natively.*")
        # check_same_thread=False: FastAPI runs sync endpoints in a thread pool.
        engine = create_engine(url, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def _enable_sqlite_foreign_keys(dbapi_connection, _record):
            # SQLite ignores foreign keys (and ON DELETE rules) unless enabled per connection.
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return engine

    # PostgreSQL: use the psycopg (v3) driver whatever scheme the URL was written with.
    if url.drivername in ("postgresql", "postgres"):
        url = url.set(drivername="postgresql+psycopg")
    return create_engine(
        url,
        pool_pre_ping=True,  # serverless hosts (e.g. Neon) drop idle connections
        pool_recycle=300,
        # Neon's pooled endpoint uses PgBouncer, which doesn't support server-side prepared statements.
        connect_args={"prepare_threshold": None},
    )


engine = _build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    """Declarative base every ORM entity ultimately inherits from."""


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request, always closed."""
    with SessionLocal() as session:
        yield session


def init_db() -> None:
    # Import entities so they register on Base.metadata before create_all.
    import entities  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _add_missing_columns()
    _make_role_names_unique_while_active()


def _add_missing_columns() -> None:
    """`create_all` only creates whole tables, so add columns introduced on existing ones."""
    added = (
        ("cards", "bank_id", (
            "ALTER TABLE cards ADD COLUMN bank_id INTEGER REFERENCES banks(id) ON DELETE SET NULL",
            "CREATE INDEX ix_cards_bank_id ON cards (bank_id)",
        )),
        ("users", "google_uid", (
            "ALTER TABLE users ADD COLUMN google_uid VARCHAR(128)",
            "CREATE UNIQUE INDEX ix_users_google_uid ON users (google_uid)",
        )),
    )
    for table, column, statements in added:
        if any(existing["name"] == column for existing in inspect(engine).get_columns(table)):
            continue
        with engine.begin() as connection:
            for statement in statements:
                connection.execute(text(statement))


def _make_role_names_unique_while_active() -> None:
    """Older databases made `roles.name` unique across deleted roles too. Swap that constraint
    for the active-only index, so a deleted role's name can be used again."""
    from entities.role import Role

    old = [c for c in inspect(engine).get_unique_constraints("roles") if c["column_names"] == ["name"]]
    if not old:
        return
    index = next(i for i in Role.__table__.indexes if i.name == "uq_roles_active_name")
    if engine.dialect.name != "sqlite":
        with engine.begin() as connection:
            connection.execute(text(f'ALTER TABLE roles DROP CONSTRAINT "{old[0]["name"]}"'))
            index.create(connection, checkfirst=True)
        return

    # SQLite can't drop a constraint, so the table is rebuilt. Foreign keys are off meanwhile:
    # dropping the old table would otherwise delete the rows that point at each role.
    columns = ", ".join(column.name for column in Role.__table__.columns)
    create = str(CreateTable(Role.__table__).compile(engine)).replace(
        "CREATE TABLE roles", "CREATE TABLE roles_new", 1
    )
    raw = engine.raw_connection()
    try:
        cursor = raw.cursor()
        cursor.execute("PRAGMA foreign_keys=OFF")
        cursor.executescript(
            f"BEGIN; {create}; INSERT INTO roles_new ({columns}) SELECT {columns} FROM roles; "
            "DROP TABLE roles; ALTER TABLE roles_new RENAME TO roles; "
            f"{CreateIndex(index).compile(engine)}; COMMIT;"
        )
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
    finally:
        raw.close()
