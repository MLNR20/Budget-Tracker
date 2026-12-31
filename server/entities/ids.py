"""Every row's id is a GUID (a UUID).

These are version 7 UUIDs: they start with the time they were made, so ids still sort in the order
rows were added, which the lists rely on to break ties.
"""
import secrets
import threading
import time
import uuid

_lock = threading.Lock()
_last = 0  # the newest (milliseconds, counter) handed out, packed into one number


def uuid7(millis: int, counter: int = 0) -> uuid.UUID:
    """A version 7 UUID: 48 bits of time, a 12-bit counter, then 62 random bits."""
    return uuid.UUID(
        int=(millis << 80) | (0x7 << 76) | ((counter & 0xFFF) << 64) | (0b10 << 62)
        | secrets.randbits(62)
    )


def new_id() -> uuid.UUID:
    """A new id, always above the last one this process made."""
    global _last
    with _lock:
        _last = max((time.time_ns() // 1_000_000) << 12, _last + 1)
        stamp = _last
    return uuid7(stamp >> 12, stamp)
