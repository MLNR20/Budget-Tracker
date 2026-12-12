"""End-to-end test: starts the API with production settings and exercises it over HTTP.

It writes data, so point SMOKE_DATABASE_URL at an empty, throwaway PostgreSQL database on this
machine:

    SMOKE_DATABASE_URL=postgresql://postgres:PASSWORD@127.0.0.1:5432/smoke python tests/smoke_test.py
"""
import json
import os
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SERVER = Path(__file__).resolve().parent.parent / "server"
PORT = 8010
BASE = f"http://127.0.0.1:{PORT}"

DB = os.environ.get("SMOKE_DATABASE_URL", "")
if urllib.parse.urlsplit(DB).hostname not in ("127.0.0.1", "localhost"):
    sys.exit("Set SMOKE_DATABASE_URL to a throwaway database on localhost.\n\n" + __doc__)

# Set (even when empty) so nothing is filled in from a developer's server/.env.
UNSET = {name: "" for name in ("DATABASE_URL", "SECRET_KEY", "FRONTEND_URL", "RENDER_EXTERNAL_URL",
                               "SMTP_HOST", "CORS_ORIGINS", "COOKIE_SECURE")}
CLEAN = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
for name in UNSET:
    CLEAN.pop(name, None)
PRODUCTION = {**CLEAN, **{k: v for k, v in UNSET.items() if k != "COOKIE_SECURE"}, "APP_ENV": "production",
              "DATABASE_URL": DB, "SECRET_KEY": secrets.token_urlsafe(48),
              "RENDER_EXTERNAL_URL": "https://example.onrender.com"}

failures = []
access = None
cookie = None


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  -> {detail}"), flush=True)
    if not ok:
        failures.append(name)


def call(method, path, body=None, form=None, headers=None):
    """One request. Returns (status, headers, parsed JSON or raw bytes)."""
    global cookie
    headers = dict(headers or {})
    data = None
    if body is not None:
        data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    if access:
        headers["Authorization"] = f"Bearer {access}"
    # Sent by hand: the cookie is Secure, and the test talks plain HTTP.
    if cookie and path.startswith("/auth"):
        headers["Cookie"] = cookie
    request = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            status, head, raw = response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        status, head, raw = error.code, error.headers, error.read()
    if head.get("set-cookie"):
        cookie = head.get("set-cookie").split(";")[0]
    if raw and "json" in head.get("content-type", ""):
        return status, head, json.loads(raw)
    return status, head, raw


def run_checks():
    global access

    status, _, body = call("GET", "/health")
    check("health", status == 200, body)
    for path in ("/", "/app.js", "/components.js", "/pages.js", "/services.js"):
        status, _, body = call("GET", path)
        check(f"client file {path}", status == 200 and len(body) > 500, status)
    for path in ("/.env", "/../server/config.py", "/%2e%2e/server/config.py", "/server/config.py"):
        status, _, _ = call("GET", path)
        check(f"server files not served {path}", status == 404, status)

    _, head, _ = call("OPTIONS", "/users/me", headers={"Origin": "http://localhost:3000",
                                                        "Access-Control-Request-Method": "GET"})
    check("dev origin rejected in production", head.get("access-control-allow-origin") is None, dict(head))

    email, password = "smoke@example.com", secrets.token_urlsafe(16)
    status, _, body = call("POST", "/users", {"first_name": "Smoke", "last_name": "Test",
                                              "email": email, "password": password})
    check("register", status == 201, body)
    status, head, body = call("POST", "/auth/login", form={"username": email, "password": password})
    check("login", status == 200, body)
    flags = head.get("set-cookie", "").lower()
    check("cookie is Secure and HttpOnly", "secure" in flags and "httponly" in flags, flags)
    status, _, body = call("POST", "/auth/refresh")
    check("refresh", status == 200, body)
    access = body["access_token"]

    def post(name, path, data=None, expected=201):
        status, _, body = call("POST", path, data)
        check(name, status == expected, body)
        return body

    budget = post("budget", "/budgets", {"name": "Food", "current_amount": "5000.00"})
    post("card", "/cards", {"budget_id": budget["id"], "name": "Lunch", "amount": "1000.00"})
    post("transaction", "/transactions",
         {"description": "Rice", "amount": "120.50", "type": "expense", "category": "Food"})
    post("recurring", "/recurring", {"description": "Rent", "amount": "10.00", "type": "expense",
                                     "category": "Home", "frequency": "monthly", "start_date": "2026-10-01"})
    post("process recurring", "/recurring/process", expected=200)
    goal = post("goal", "/goals", {"name": "Trip", "target_amount": "9000.00",
                                   "start_date": "2026-12-01", "target_date": "2027-06-01"})
    post("goal budget", f"/goals/{goal['id']}/budgets", {"budget_id": budget["id"]}, expected=200)
    post("goal expense", f"/goals/{goal['id']}/expenses", {"description": "Flight", "amount": "3000.00"})

    for path in ("/users/me", "/users/me/access", "/budgets", "/budgets/paged?search=fo", "/budgets/options",
                 "/cards/paged?search=LUN", "/transactions/paged?page=1&search=ri&category=Food",
                 "/transactions/summary", "/analytics?type=expense&group_by=day&tz_offset_minutes=480",
                 "/analytics?type=expense&group_by=month", "/goals/paged", "/recurring/paged"):
        status, _, body = call("GET", path)
        check(f"GET {path}", status == 200, body)
    status, _, body = call("GET", "/reports/expenses/pdf?tz_offset_minutes=480")
    check("expense PDF", status == 200 and body[:4] == b"%PDF", status)

    status, _, _ = call("GET", "/roles/paged")
    check("admin pages refused before admin", status == 403, status)
    granted = subprocess.run([sys.executable, "grant_admin.py", email], cwd=SERVER, capture_output=True,
                             text=True, env={**CLEAN, "DATABASE_URL": DB})
    check("grant_admin", granted.returncode == 0, granted.stderr[-500:])
    for path in ("/roles/paged", "/accounts/paged"):
        status, _, body = call("GET", path)
        check(f"GET {path}", status == 200, body)

    post("forgot password", "/auth/forgot-password", {"email": email}, expected=200)
    time.sleep(1)  # the email is handled after the response
    post("logout", "/auth/logout", expected=204)


def main():
    refused = subprocess.run([sys.executable, "-c", "import config"], cwd=SERVER, capture_output=True,
                             text=True, env={**CLEAN, **UNSET, "APP_ENV": "production"})
    check("refuses to start without variables",
          refused.returncode != 0 and "DATABASE_URL, SECRET_KEY, FRONTEND_URL" in refused.stderr,
          refused.stderr[-500:])

    with tempfile.TemporaryDirectory() as folder:
        log_path = Path(folder) / "server.log"
        with open(log_path, "w") as log:
            server = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "main:app", "--port", str(PORT)],
                cwd=SERVER, env=PRODUCTION, stdout=log, stderr=log,
            )
            try:
                for _ in range(60):
                    try:
                        call("GET", "/health")
                        break
                    except OSError:
                        time.sleep(0.5)
                run_checks()
            except Exception as error:
                check("test run completed", False, repr(error))
            finally:
                server.terminate()
                server.wait(timeout=20)
        text = log_path.read_text(errors="replace")

    check("reset link not written to the log",
          "reset-password=" not in text and "SMTP is not configured" in text, text[-500:])
    check("no server errors in the log", "Traceback" not in text, text[text.find("Traceback"):][:2000])
    print(f"\n{len(failures)} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
