"""What a report says, independent of the file format it is written in."""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal


class Share(float):
    """A fraction of a whole, shown as a percentage."""


Cell = str | int | date | Decimal | Share


@dataclass(frozen=True)
class Column:
    name: str
    width: float  # fraction of the page's content width, for paged formats
    unit: str | None = None  # "PHP" for money, "%" for shares


@dataclass(frozen=True)
class ReportDocument:
    title: str
    author: str
    details: list[str]  # lines under the title
    summary: str
    columns: list[Column]
    rows: list[list[Cell]]
    empty_text: str
    total: Decimal | None = None  # sum of the last column, when it has one


@dataclass(frozen=True)
class ExportedFile:
    filename: str
    content: bytes
    media_type: str


def money(amount: Decimal) -> str:
    # "PHP", not the peso sign: the built-in PDF fonts have no glyph for it.
    return f"PHP {amount:,.2f}"


def day(value: date) -> str:
    return f"{value:%b} {value.day}, {value.year}"
