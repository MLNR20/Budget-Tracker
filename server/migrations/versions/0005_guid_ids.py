"""every id becomes a GUID

Primary and foreign keys change from numbers to UUIDs. Neither PostgreSQL nor SQLite can turn one
into the other in place, so each table's rows are read, the table is rebuilt, and the rows are put
back with new ids. On PostgreSQL this is one transaction: it all happens or none of it does.

Revision ID: 0005
Revises: 0004
"""
import logging
import secrets
import uuid
from datetime import timezone
from typing import Callable

from alembic import op
import sqlalchemy as sa

from migrations.guid_schema import metadata

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

log = logging.getLogger("alembic.runtime.migration")


def upgrade() -> None:
    _rebuild(metadata, old_type=sa.Integer(), new_ids=_guids)


def downgrade() -> None:
    _rebuild(_numbered_schema(), old_type=sa.Uuid(), new_ids=_numbers)
    if op.get_bind().dialect.name == "postgresql":
        _move_sequences_past_the_rows()


def _rebuild(schema: sa.MetaData, old_type: sa.types.TypeEngine, new_ids: Callable) -> None:
    """Replace every table with the one in `schema`, giving each row a new id."""
    connection = op.get_bind()
    tables = schema.sorted_tables  # parents before the tables that point at them
    inspector = sa.inspect(connection)
    is_id = {
        (t.name, c.name)
        for t in metadata.sorted_tables
        for c in t.columns
        if isinstance(c.type, sa.Uuid)
    }

    # Read everything, with the ids as they are now.
    rows: dict[str, list[dict]] = {}
    extra: dict[str, list[tuple[str, sa.types.TypeEngine]]] = {}
    for table in tables:
        columns = [
            sa.column(c.name, old_type if (table.name, c.name) in is_id else c.type)
            for c in table.columns
        ]
        # A column an old database has that the app no longer uses is carried over, not dropped.
        extra[table.name] = [
            (c["name"], c["type"])
            for c in inspector.get_columns(table.name)
            if c["name"] not in table.columns
        ]
        columns += [sa.column(name, type_) for name, type_ in extra[table.name]]
        found = connection.execute(sa.select(sa.table(table.name, *columns)))
        rows[table.name] = [dict(row) for row in found.mappings()]

    # Work out every new id, and check every link, before anything is changed.
    ids = {
        t.name: new_ids(rows[t.name], list(t.primary_key.columns)[0].name) for t in tables
    }
    for table in tables:
        for column in table.columns:
            if (table.name, column.name) not in is_id:
                continue
            keys = list(column.foreign_keys)
            target = ids[keys[0].column.table.name] if keys else ids[table.name]
            for row in rows[table.name]:
                old = row[column.name]
                if old is None:
                    continue
                if old not in target and not column.nullable:
                    raise RuntimeError(f"{table.name}.{column.name} points at missing row {old}")
                row[column.name] = target.get(old)

    for table in reversed(tables):
        op.drop_table(table.name)
    schema.create_all(connection)
    for table in tables:
        for name, type_ in extra[table.name]:
            op.add_column(table.name, sa.Column(name, type_, nullable=True))
        if rows[table.name]:
            columns = [sa.column(c.name, c.type) for c in table.columns]
            columns += [sa.column(name, type_) for name, type_ in extra[table.name]]
            connection.execute(sa.table(table.name, *columns).insert(), rows[table.name])
        log.info("%s: %d rows given new ids", table.name, len(rows[table.name]))


def _guids(rows: list[dict], key: str) -> dict[int, uuid.UUID]:
    """Old number -> GUID. The GUIDs sort in the same order as the numbers did."""
    ids, millis, counter = {}, 0, 0
    for row in sorted(rows, key=lambda r: r[key]):
        created = row["date_created"]
        if created.tzinfo is None:  # SQLite hands back stored UTC times without a zone
            created = created.replace(tzinfo=timezone.utc)
        at = int(created.timestamp() * 1000)
        if at > millis:
            millis, counter = at, 0
        elif counter < 0xFFF:
            counter += 1
        else:
            millis, counter = millis + 1, 0
        ids[row[key]] = _uuid7(millis, counter)
    return ids


def _uuid7(millis: int, counter: int) -> uuid.UUID:
    # A copy of entities/ids.py: a revision keeps doing what it did when it was written.
    return uuid.UUID(
        int=(millis << 80) | (0x7 << 76) | (counter << 64) | (0b10 << 62) | secrets.randbits(62)
    )


def _numbers(rows: list[dict], key: str) -> dict[uuid.UUID, int]:
    return {row[key]: n for n, row in enumerate(sorted(rows, key=lambda r: r[key].int), start=1)}


def _numbered_schema() -> sa.MetaData:
    """The schema before this revision: the same tables, with numbers for ids."""
    schema = sa.MetaData()
    for table in metadata.sorted_tables:
        for column in table.to_metadata(schema).columns:
            if isinstance(column.type, sa.Uuid):
                column.type = sa.Integer()
    return schema


def _move_sequences_past_the_rows() -> None:
    for table in metadata.sorted_tables:
        key = list(table.primary_key.columns)[0].name
        op.execute(
            f"SELECT setval(pg_get_serial_sequence('{table.name}', '{key}'), "
            f"COALESCE(MAX({key}), 0) + 1, false) FROM {table.name}"
        )
