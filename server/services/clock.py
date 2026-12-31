from datetime import date, datetime, time, timezone, tzinfo
from zoneinfo import ZoneInfo

from config import APP_TIMEZONE


def local_today() -> date:
    """Today's calendar date in APP_TIMEZONE (not the server's UTC date)."""
    return datetime.now(ZoneInfo(APP_TIMEZONE)).date()


def local_date(created: datetime, tz: tzinfo) -> date:
    """The calendar date of a stored timestamp, as seen in `tz`."""
    if created.tzinfo is None:  # SQLite returns naive datetimes; they were stored as UTC
        created = created.replace(tzinfo=timezone.utc)
    return created.astimezone(tz).date()


def moment_of(day: date) -> datetime:
    """The stored (UTC) time for something dated `day`: now if that is today, else noon in
    APP_TIMEZONE, which is the same calendar day for readers on either side of it."""
    if day == local_today():
        return datetime.now(timezone.utc)
    return datetime.combine(day, time(12), ZoneInfo(APP_TIMEZONE)).astimezone(timezone.utc)
