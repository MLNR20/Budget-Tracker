"""What every expense PDF shares. Subclasses only say what goes in the body."""

import re
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Flowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

PAGE_WIDTH = A4[0]
MARGIN = 18 * mm
CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN

_styles = getSampleStyleSheet()
CELL = ParagraphStyle("Cell", parent=_styles["BodyText"], fontSize=9, leading=12)
CELL_RIGHT = ParagraphStyle("CellRight", parent=CELL, alignment=TA_RIGHT)
CELL_HEAD = ParagraphStyle("CellHead", parent=CELL, fontName="Helvetica-Bold")
CELL_HEAD_RIGHT = ParagraphStyle("CellHeadRight", parent=CELL_HEAD, alignment=TA_RIGHT)
SUBTITLE = ParagraphStyle("Subtitle", parent=CELL, textColor=colors.HexColor("#64748b"))
TITLE = _styles["Title"]

# Table looks shared by every PDF: the header row, and the tint of alternate rows.
HEADER_STYLE = [
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dbeafe")),
]
STRIPES = colors.HexColor("#f8fafc")

# Control characters that would break reportlab's markup parser.
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


@dataclass(frozen=True)
class ExpenseLine:
    spent_on: date
    description: str
    category: str
    amount: Decimal


@dataclass(frozen=True)
class ExpenseReportData:
    owner_name: str
    generated_on: date
    expenses: list[ExpenseLine]  # oldest first
    date_from: date | None = None
    date_to: date | None = None
    category: str | None = None

    @property
    def total(self) -> Decimal:
        return sum((line.amount for line in self.expenses), Decimal("0.00"))


def money(amount: Decimal) -> str:
    # "PHP", not the peso sign: the built-in PDF fonts have no glyph for it.
    return f"PHP {amount:,.2f}"


def day(value: date) -> str:
    return f"{value:%b} {value.day}, {value.year}"


def text(value: str, style: ParagraphStyle = CELL) -> Paragraph:
    """A wrapping paragraph of plain text. Escaped, so user input is never read as markup."""
    return Paragraph(escape(_CONTROL_CHARS.sub("", value)), style)


def page_number(canvas, document) -> None:
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.drawRightString(PAGE_WIDTH - MARGIN, MARGIN / 2, f"Page {document.page}")
    canvas.restoreState()


class ExpensePdfReport(ABC):
    """Template for one kind of expense PDF: heading, totals line, body and page numbers."""

    title: str

    def __init__(self, data: ExpenseReportData):
        self.data = data

    @abstractmethod
    def body(self) -> list[Flowable]:
        """The report's own content. Only called when there is at least one expense."""

    def render(self) -> bytes:
        buffer = BytesIO()
        document = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            leftMargin=MARGIN,
            rightMargin=MARGIN,
            topMargin=MARGIN,
            bottomMargin=MARGIN,
            title=self.title,
            author=self.data.owner_name,
        )
        story = self._heading()
        if self.data.expenses:
            story += self.body()
        else:
            story.append(text("No expenses match these filters."))
        document.build(story, onFirstPage=page_number, onLaterPages=page_number)
        return buffer.getvalue()

    def table(
        self, header: list[str], rows: list[list[str]], widths: list[float], total: str
    ) -> Table:
        """A striped table whose last column holds amounts, closed by a total row.

        `widths` are fractions of the page's content width. The header repeats on every page.
        """
        last = len(header) - 1

        def cells(values: list[str], left: ParagraphStyle, right: ParagraphStyle) -> list:
            return [text(v, right if i == last else left) for i, v in enumerate(values)]

        data = [
            cells(header, CELL_HEAD, CELL_HEAD_RIGHT),
            *(cells(row, CELL, CELL_RIGHT) for row in rows),
            cells(["Total", *[""] * (last - 1), total], CELL_HEAD, CELL_HEAD_RIGHT),
        ]
        table = Table(data, colWidths=[w * CONTENT_WIDTH for w in widths], repeatRows=1)
        table.setStyle(
            TableStyle(
                [
                    *HEADER_STYLE,
                    ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, STRIPES]),
                    ("LINEABOVE", (0, -1), (-1, -1), 1, colors.HexColor("#2563eb")),
                ]
            )
        )
        return table

    def _heading(self) -> list[Flowable]:
        data = self.data
        if data.date_from and data.date_to:
            period = f"{day(data.date_from)} to {day(data.date_to)}"
        elif data.date_from:
            period = f"From {day(data.date_from)}"
        elif data.date_to:
            period = f"Up to {day(data.date_to)}"
        else:
            period = "All dates"
        count = len(data.expenses)
        summary = f"{count} expense{'' if count == 1 else 's'}, {money(data.total)} in total"
        return [
            text(self.title, TITLE),
            text(f"{data.owner_name} | Generated {day(data.generated_on)}", SUBTITLE),
            text(f"{period} | {data.category or 'All categories'}", SUBTITLE),
            Spacer(1, 4 * mm),
            text(summary, CELL_HEAD),
            Spacer(1, 4 * mm),
        ]
