"""Sliding-window rate limits for the endpoints where a password, token or email can be guessed.

Counts are held in memory: they reset when the server restarts and aren't shared between instances,
which suits the single instance this app runs as.
"""
import math
import time
from collections import deque
from dataclasses import dataclass
from threading import Lock

from services.exceptions import RateLimitError


@dataclass(frozen=True)
class Limit:
    name: str
    attempts: int
    window: int  # seconds


# Only failed sign-ins count (see the login route). The per-email limits hold whatever address the
# requests come from; the price is that someone else can lock an email out for the window.
LOGIN_BY_IP = Limit("login-ip", 20, 15 * 60)
LOGIN_BY_EMAIL = Limit("login-email", 5, 15 * 60)
FORGOT_BY_IP = Limit("forgot-ip", 10, 60 * 60)
FORGOT_BY_EMAIL = Limit("forgot-email", 3, 60 * 60)
RESET_BY_IP = Limit("reset-ip", 10, 15 * 60)
REGISTER_BY_IP = Limit("register-ip", 5, 60 * 60)
# Signed-in users confirming their password; only failures count. Keyed by account, so a stolen
# access token can't be used to guess it from many addresses.
PASSWORD_CHECK_BY_USER = Limit("password-check-user", 5, 15 * 60)


class RateLimiter:
    def __init__(self, max_keys: int = 10_000):
        self._hits: dict[tuple[Limit, str], deque[float]] = {}
        self._max_keys = max_keys
        self._lock = Lock()

    def acquire(self, *checks: tuple[Limit, str]) -> None:
        """Count one attempt against every (limit, key), or none of them if any is used up.

        Checking and counting happen together, so parallel requests can't slip past a limit.
        """
        with self._lock:
            now = time.monotonic()
            wait = 0.0
            for limit, key in checks:
                hits = self._hits.get((limit, key))
                if hits is None:
                    continue
                while hits and hits[0] <= now - limit.window:
                    hits.popleft()
                if len(hits) >= limit.attempts:
                    wait = max(wait, hits[0] + limit.window - now)
            if wait:
                raise RateLimitError(math.ceil(wait))
            for check in checks:
                self._hits.setdefault(check, deque()).append(now)
            self._trim(now)

    def release(self, limit: Limit, key: str) -> None:
        """Take back one counted attempt (it turned out to be legitimate)."""
        with self._lock:
            hits = self._hits.get((limit, key))
            if hits:
                hits.pop()

    def clear(self, limit: Limit, key: str) -> None:
        with self._lock:
            self._hits.pop((limit, key), None)

    def _trim(self, now: float) -> None:
        """Bound the memory used by someone cycling through emails or addresses."""
        if len(self._hits) <= self._max_keys:
            return
        for (limit, key), hits in list(self._hits.items()):
            if not hits or hits[-1] <= now - limit.window:
                del self._hits[(limit, key)]
        while len(self._hits) > self._max_keys:
            del self._hits[next(iter(self._hits))]  # oldest first


limiter = RateLimiter()
