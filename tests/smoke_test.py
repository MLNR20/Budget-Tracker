"""End-to-end test: starts the API with production settings and exercises it over HTTP.

It writes data, so point SMOKE_DATABASE_URL at an empty, throwaway PostgreSQL database on this
machine:

    SMOKE_DATABASE_URL=postgresql://postgres:PASSWORD@127.0.0.1:5432/smoke python tests/smoke_test.py
"""
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SERVER = Path(__file__).resolve().parent.parent / "server"
with socket.socket() as probe:  # a free port: another program may be using any fixed one
    probe.bind(("127.0.0.1", 0))
    PORT = probe.getsockname()[1]
BASE = f"http://127.0.0.1:{PORT}"

DB = os.environ.get("SMOKE_DATABASE_URL", "")
if urllib.parse.urlsplit(DB).hostname not in ("127.0.0.1", "localhost"):
    sys.exit("Set SMOKE_DATABASE_URL to a throwaway database on localhost.\n\n" + __doc__)

# Set (even when empty) so nothing is filled in from a developer's server/.env.
UNSET = {name: "" for name in ("DATABASE_URL", "SECRET_KEY", "FRONTEND_URL", "RENDER_EXTERNAL_URL",
                               "SMTP_HOST", "CORS_ORIGINS", "COOKIE_SECURE",
                               "CLIENT_IP_HEADER")}
CLEAN = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
for name in UNSET:
    CLEAN.pop(name, None)
PRODUCTION = {**CLEAN, **{k: v for k, v in UNSET.items() if k != "COOKIE_SECURE"}, "APP_ENV": "production",
              "DATABASE_URL": DB, "SECRET_KEY": secrets.token_urlsafe(48),
              "RENDER_EXTERNAL_URL": "https://example.onrender.com",
              "CLIENT_IP_HEADER": "CF-Connecting-IP"}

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
        status, head, body = call("GET", path)
        check(f"client file {path}", status == 200 and len(body) > 500, status)
        # Browsers must ask for a newer copy each time, and get an empty 304 when there is none.
        again, repeat, _ = call("GET", path, headers={"If-None-Match": head.get("etag", "")})
        check(f"client file {path} is revalidated",
              head.get("cache-control") == repeat.get("cache-control") == "no-cache" and again == 304,
              (head.get("cache-control"), again))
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


def count_open(table, ended_column, *emails):
    """Tokens in `table` not yet used or revoked, for the accounts with these emails."""
    query = ("import sys; from sqlalchemy import text; from database import SessionLocal; "
             f"print(SessionLocal().scalar(text('select count(*) from {table} t join users u "
             f"on u.id = t.user_id where t.{ended_column} is null and u.email = any(:emails)'), "
             "{'emails': sys.argv[1:]}))")
    result = subprocess.run([sys.executable, "-c", query, *emails], cwd=SERVER, capture_output=True,
                            text=True, env={**CLEAN, "DATABASE_URL": DB})
    return result.stdout.strip() or result.stderr[-500:]


def check_account_changes():
    """Email and password changes by a signed-in user."""
    global access
    access = None
    visitor = {"CF-Connecting-IP": "203.0.113.20"}  # its own, so no other check's limits are used up
    email, password = "change@example.com", secrets.token_urlsafe(16)
    new_email, new_password = "changed@example.com", secrets.token_urlsafe(16)

    def login(email, password):
        return call("POST", "/auth/login", form={"username": email, "password": password}, headers=visitor)

    def update(**data):
        status, _, body = call("PATCH", "/users/me", data)
        return status, body

    def set_password(current, new):
        return call("POST", "/users/me/password", {"current_password": current, "new_password": new})[0]

    def current_email():
        return call("GET", "/users/me")[2]["email"]

    def outstanding_reset_links():
        return count_open("password_reset_tokens", "used_at", email, new_email)

    status, _, body = call("POST", "/users", {"first_name": "Change", "last_name": "Test",
                                              "email": email, "password": password}, headers=visitor)
    check("register for account changes", status == 201, body)
    access = login(email, password)[2]["access_token"]

    status, body = update(password=new_password)
    check("PATCH can't set the password", status == 422 and login(email, password)[0] == 200, body)
    status, body = update(first_name="Changed", email="Change@Example.com")
    check("other details and the same email need no password",
          status == 200 and body["first_name"] == "Changed" and body["email"] == email, body)

    call("POST", "/auth/forgot-password", {"email": email}, headers=visitor)
    time.sleep(1)  # the email is handled after the response
    check("a reset link is outstanding", outstanding_reset_links() == "1", outstanding_reset_links())

    status, body = update(email=new_email)
    check("changing the email needs the current password",
          status == 422 and current_email() == email, body)
    status, body = update(email=new_email, current_password="wrong-password")
    check("a wrong current password is refused",
          status == 422 and current_email() == email, body)
    status, body = update(email=new_email, current_password=password)
    check("email changes with the current password",
          status == 200 and body["email"] == new_email and login(new_email, password)[0] == 200, body)
    check("the old address's reset link is cancelled",
          outstanding_reset_links() == "0", outstanding_reset_links())

    # Five failures, shared between the two routes. The success above cleared the earlier one.
    codes = [update(email=email, current_password="wrong-password")[0] for _ in range(3)]
    codes += [set_password("wrong-password", new_password) for _ in range(2)]
    check("five wrong current passwords are answered", codes == [422] * 5, codes)
    codes = [update(email=email, current_password=password)[0], set_password(password, new_password),
             call("DELETE", "/users/me", {"current_password": password})[0]]
    check("then even the right one is limited, on all three routes",
          codes == [429] * 3 and current_email() == new_email, codes)
    status, body = update(last_name="Still")
    check("other details can still be saved while limited", status == 200, body)
    access = None


def check_password_change_and_deactivation():
    global access, cookie
    access = cookie = None
    visitor = {"CF-Connecting-IP": "203.0.113.30"}
    email = "leaving@example.com"
    password, new_password = secrets.token_urlsafe(16), secrets.token_urlsafe(16)

    def login(password):
        return call("POST", "/auth/login", form={"username": email, "password": password}, headers=visitor)

    def deactivate(body=None):
        return call("DELETE", "/users/me", body)[0]

    def reset_links():
        return count_open("password_reset_tokens", "used_at", email)

    def sessions():
        return count_open("refresh_tokens", "revoked_at", email)

    status, _, body = call("POST", "/users", {"first_name": "Leaving", "last_name": "Test",
                                              "email": email, "password": password}, headers=visitor)
    check("register for deactivation", status == 201, body)
    access = login(password)[2]["access_token"]

    call("POST", "/auth/forgot-password", {"email": email}, headers=visitor)
    time.sleep(1)  # the email is handled after the response
    check("a reset link is outstanding before the password change", reset_links() == "1", reset_links())
    status, _, body = call("POST", "/users/me/password",
                           {"current_password": password, "new_password": new_password})
    check("password changes with the current password", status == 204, body)
    check("a password change cancels the reset link", reset_links() == "0", reset_links())

    access = login(new_password)[2]["access_token"]
    login(new_password)  # a second session, e.g. another device
    check("two sessions are open", sessions() == "2", sessions())

    code = deactivate()
    check("deactivating needs the current password", code == 422 and login(new_password)[0] == 200, code)
    code = deactivate({"current_password": password})
    check("deactivating refuses a wrong password", code == 422 and login(new_password)[0] == 200, code)
    code = deactivate({"current_password": new_password})
    check("deactivates with the current password", code == 204, code)
    check("deactivating revokes every refresh token", sessions() == "0", sessions())

    codes = [call("GET", "/users/me")[0], call("POST", "/auth/refresh")[0], login(new_password)[0]]
    check("a deactivated account is locked out", codes == [401] * 3, codes)
    access = cookie = None


def check_rate_limits():
    """Run last: it deliberately uses up limits. Each block gets its own addresses."""

    def attempt(path, ip, body=None, form=None, forwarded=None, header="CF-Connecting-IP"):
        headers = {header: ip} if ip else {}
        if forwarded:
            headers["X-Forwarded-For"] = forwarded
        return call("POST", path, body, form=form, headers=headers)

    def login(email, password, ip, **extra):
        return attempt("/auth/login", ip, form={"username": email, "password": password}, **extra)

    email, password = "limits@example.com", secrets.token_urlsafe(16)
    account = {"first_name": "Rate", "last_name": "Limit", "email": email, "password": password}
    check("register for limit checks", attempt("/users", "203.0.113.1", account)[0] == 201)

    codes = [login(email, password, "203.0.113.2")[0] for _ in range(8)]
    check("successful sign-ins are not limited", codes == [200] * 8, codes)

    codes = [login(email, "wrong-password", "203.0.113.3")[0] for _ in range(5)]
    check("five failed sign-ins are answered", codes == [401] * 5, codes)
    status, head, body = login(email, password, "203.0.113.4")
    check("then the email is limited, from any address",
          status == 429 and int(head.get("retry-after", 0)) > 0 and "Try again in" in body["detail"], body)

    codes = [login(f"nobody{n}@example.com", "wrong", "203.0.113.5", forwarded=f"198.51.100.{n}")[0]
             for n in range(21)]
    check("an address is limited across emails, whatever X-Forwarded-For says",
          codes == [401] * 20 + [429], codes)
    check("other addresses can still try", login("someone@example.com", "wrong", "203.0.113.6")[0] == 401)

    # Without the edge's header, the entry the proxy appended counts, not the ones sent before it.
    codes = [login(f"proxy{n}@example.com", "wrong", None, forwarded=f"198.51.100.{n}, 192.0.2.9")[0]
             for n in range(21)]
    check("a made-up first X-Forwarded-For entry doesn't help", codes == [401] * 20 + [429], codes)

    for label, address in (("known", email), ("unknown", "stranger@example.com")):
        codes = [attempt("/auth/forgot-password", "203.0.113.7", {"email": address})[0] for _ in range(4)]
        check(f"forgot password is limited for a {label} email", codes == [200] * 3 + [429], codes)

    codes = [attempt("/auth/reset-password", "203.0.113.8",
                     {"token": "not-a-token", "new_password": "long-enough-1"})[0] for _ in range(11)]
    check("reset password is limited", codes == [422] * 10 + [429], codes)

    codes = [attempt("/users", "203.0.113.9", account)[0] for _ in range(6)]
    check("account creation is limited", codes == [409] * 5 + [429], codes)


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
                check_account_changes()
                check_password_change_and_deactivation()
                check_rate_limits()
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
