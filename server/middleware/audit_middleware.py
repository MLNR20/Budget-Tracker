import json
import re
from typing import Any, Callable
from urllib.parse import parse_qsl

from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from listeners import AuditEvent
from security import decode_access_token

# Always audited. A GET (a view) is audited too, but only from a signed-in user, which leaves out
# the client's files, health checks and the sign-in screen.
CHANGING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
# Opening a page changes nothing, and the page listener records it in its own table.
PAGE_VISIT = re.compile(r"^/pages/[^/]+/visit$")
# Larger bodies are not stored.
MAX_BODY_BYTES = 10_000
REDACTED = "[REDACTED]"
# Matched anywhere in a field name, so `new_password` and `refresh_token` are covered too.
SENSITIVE_KEYS = ("password", "token", "secret", "reset_code")


def _redact(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            key: REDACTED if any(s in key.lower() for s in SENSITIVE_KEYS) else _redact(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_redact(item) for item in value]
    return value


def _safe_body(body: bytes, content_type: str) -> Any:
    """The body as redacted data. Anything that can't be redacted field by field is left out."""
    if not body:
        return None
    media_type = content_type.split(";")[0].strip().lower()
    try:
        if media_type == "application/x-www-form-urlencoded":
            return _redact(dict(parse_qsl(body.decode(), keep_blank_values=True)))
        if media_type == "application/json":
            # NaN and Infinity are not valid JSON for the database column.
            data = json.loads(body, parse_constant=lambda _: None)
            if isinstance(data, (dict, list)):
                return _redact(data)
    except (ValueError, RecursionError):
        pass
    return "[omitted: unreadable]"


def _user_id(authorization: str) -> int | None:
    scheme, _, token = authorization.partition(" ")
    return decode_access_token(token) if scheme.lower() == "bearer" else None


class AuditMiddleware:
    """Watches each change and each signed-in view, and hands an `AuditEvent` to the listener.

    The user is taken from the access token. A route that knows who is asking without one (login,
    logout, refresh) says so by setting `request.state.audit_user_id`.

    Plain ASGI (not `BaseHTTPMiddleware`) so it can copy the body as the app reads it.
    """

    def __init__(self, app: ASGIApp, listener: Callable[[AuditEvent], None]):
        self.app = app
        self.listener = listener

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or PAGE_VISIT.match(scope["path"]):
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        user_id = _user_id(headers.get("authorization", ""))
        method = scope["method"]
        if method not in CHANGING_METHODS and not (method == "GET" and user_id is not None):
            await self.app(scope, receive, send)
            return

        body = bytearray()
        too_large = False
        status_code = 500  # what the client gets if the app fails before answering

        async def receive_and_copy() -> Message:
            nonlocal too_large
            message = await receive()
            if message["type"] == "http.request":
                chunk = message.get("body", b"")
                if too_large or len(body) + len(chunk) > MAX_BODY_BYTES:
                    too_large = True
                else:
                    body.extend(chunk)
            return message

        async def send_and_note_status(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
            await send(message)

        try:
            await self.app(scope, receive_and_copy, send_and_note_status)
        finally:
            query = scope.get("query_string", b"").decode("latin-1")
            event = AuditEvent(
                payload={
                    "method": scope["method"],
                    "path": scope["path"],
                    "query": _redact(dict(parse_qsl(query, keep_blank_values=True))),
                    "body": "[omitted: too large]"
                    if too_large
                    else _safe_body(bytes(body), headers.get("content-type", "")),
                    "status_code": status_code,
                },
                success=status_code < 400,
                sent_by_user_id=scope.get("state", {}).get("audit_user_id") or user_id,
            )
            # The write is blocking database work, so keep it off the event loop.
            await run_in_threadpool(self.listener, event)
