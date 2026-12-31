"""One-time fixes for a database made before migrations existed (no `alembic_version` table).

Its tables were built by `create_all` plus these changes. Run after revision 0001, which adds any
table it lacks. New schema changes go in a revision, not here.
"""

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.schema import CreateIndex, CreateTable

from migrations.baseline_schema import roles


def upgrade(engine: Engine) -> None:
    _add_missing_columns(engine)
    _make_role_names_unique_while_active(engine)


def _add_missing_columns(engine: Engine) -> None:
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


def _make_role_names_unique_while_active(engine: Engine) -> None:
    """Older databases made `roles.name` unique across deleted roles too. Swap that constraint
    for the active-only index, so a deleted role's name can be used again."""
    old = [c for c in inspect(engine).get_unique_constraints("roles") if c["column_names"] == ["name"]]
    if not old:
        return
    index = next(i for i in roles.indexes if i.name == "uq_roles_active_name")
    if engine.dialect.name != "sqlite":
        with engine.begin() as connection:
            connection.execute(text(f'ALTER TABLE roles DROP CONSTRAINT "{old[0]["name"]}"'))
            index.create(connection, checkfirst=True)
        return

    # SQLite can't drop a constraint, so the table is rebuilt. Foreign keys are off meanwhile:
    # dropping the old table would otherwise delete the rows that point at each role.
    columns = ", ".join(column.name for column in roles.columns)
    create = str(CreateTable(roles).compile(engine)).replace(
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
