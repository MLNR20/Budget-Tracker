"""One exporter per file format. Each writes any ReportDocument."""

import csv
import enum
import re
from abc import ABC, abstractmethod
from datetime import date
from decimal import Decimal
from io import BytesIO, StringIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from services.reports.document import Cell, ExportedFile, ReportDocument, Share, day, money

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

# Control characters that would break reportlab's markup parser.
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
# A spreadsheet runs a cell starting with one of these as a formula.
_FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")


class Exporter(ABC):
    extension: str
    media_type: str

    @abstractmethod
    def render(self, document: ReportDocument) -> bytes:
        """The document as a file in this format."""

    def export(self, document: ReportDocument, name: str) -> ExportedFile:
        return ExportedFile(f"{name}.{self.extension}", self.render(document), self.media_type)


def _text(value: str, style: ParagraphStyle = CELL) -> Paragraph:
    """A wrapping paragraph of plain text. Escaped, so user input is never read as markup."""
    return Paragraph(escape(_CONTROL_CHARS.sub("", value)), style)


def _printed(value: Cell) -> str:
    if isinstance(value, Decimal):
        return money(value)
    if isinstance(value, date):
        return day(value)
    if isinstance(value, Share):
        return f"{value:.1%}"
    return str(value)


def _page_number(canvas, document) -> None:
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.drawRightString(PAGE_WIDTH - MARGIN, MARGIN / 2, f"Page {document.page}")
    canvas.restoreState()


class PdfExporter(Exporter):
    """Heading, summary, a striped table (with a total row if there is one) and page numbers."""

    extension = "pdf"
    media_type = "application/pdf"

    def render(self, document: ReportDocument) -> bytes:
        buffer = BytesIO()
        pdf = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            leftMargin=MARGIN,
            rightMargin=MARGIN,
            topMargin=MARGIN,
            bottomMargin=MARGIN,
            title=document.title,
            author=document.author,
        )
        story = [
            _text(document.title, TITLE),
            *(_text(line, SUBTITLE) for line in document.details),
            Spacer(1, 4 * mm),
            _text(document.summary, CELL_HEAD),
            Spacer(1, 4 * mm),
            self._table(document) if document.rows else _text(document.empty_text),
        ]
        pdf.build(story, onFirstPage=_page_number, onLaterPages=_page_number)
        return buffer.getvalue()

    def _table(self, document: ReportDocument) -> Table:
        columns = document.columns

        def cells(values: list[str], left: ParagraphStyle, right: ParagraphStyle) -> list:
            return [_text(v, right if c.unit == "PHP" else left) for c, v in zip(columns, values)]

        data = [
            cells([c.name for c in columns], CELL_HEAD, CELL_HEAD_RIGHT),
            *(cells([_printed(v) for v in row], CELL, CELL_RIGHT) for row in document.rows),
        ]
        style = [
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dbeafe")),
        ]
        last_body_row = -1
        if document.total is not None:
            blanks = [""] * (len(columns) - 2)
            data.append(
                cells(["Total", *blanks, money(document.total)], CELL_HEAD, CELL_HEAD_RIGHT)
            )
            style.append(("LINEABOVE", (0, -1), (-1, -1), 1, colors.HexColor("#2563eb")))
            last_body_row = -2
        style.append(
            ("ROWBACKGROUNDS", (0, 1), (-1, last_body_row), [colors.white, colors.HexColor("#f8fafc")])
        )
        # The header repeats on every page.
        table = Table(data, colWidths=[c.width * CONTENT_WIDTH for c in columns], repeatRows=1)
        table.setStyle(TableStyle(style))
        return table


def _plain(value: Cell) -> str:
    """A value a spreadsheet can sort and add up: ISO dates and bare numbers."""
    if isinstance(value, Decimal):
        return f"{value:.2f}"
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Share):
        return f"{value * 100:.1f}"
    if isinstance(value, int):
        return str(value)
    return f"'{value}" if value.startswith(_FORMULA_STARTS) else value


class CsvExporter(Exporter):
    """The column names and the rows only: no heading or total row to get in a spreadsheet's way."""

    extension = "csv"
    media_type = "text/csv; charset=utf-8"

    def render(self, document: ReportDocument) -> bytes:
        buffer = StringIO()
        writer = csv.writer(buffer)
        writer.writerow([f"{c.name} ({c.unit})" if c.unit else c.name for c in document.columns])
        writer.writerows([_plain(v) for v in row] for row in document.rows)
        # The byte-order mark tells Excel the file is UTF-8.
        return buffer.getvalue().encode("utf-8-sig")


class ExportFormat(str, enum.Enum):
    pdf = "pdf"
    csv = "csv"


class ExporterFactory:
    """The one place that knows which class writes which format.

    To add a format: subclass Exporter, add a member to ExportFormat and register the class here.
    """

    _exporters: dict[ExportFormat, type[Exporter]] = {
        ExportFormat.pdf: PdfExporter,
        ExportFormat.csv: CsvExporter,
    }

    @classmethod
    def create(cls, file_format: ExportFormat) -> Exporter:
        return cls._exporters[file_format]()
