"""End-to-end test: starts the API with production settings and exercises it over HTTP.

It writes data, so point SMOKE_DATABASE_URL at an empty, throwaway PostgreSQL database on this
machine:

    SMOKE_DATABASE_URL=postgresql://postgres:PASSWORD@127.0.0.1:5432/smoke python tests/smoke_test.py
"""
import json
from datetime import date
import os
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import uuid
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
                               "CLIENT_IP_HEADER", "PASSWORD_RESET_CODE", "ADMIN_EMAILS",
                               "FIREBASE_API_KEY", "FIREBASE_AUTH_DOMAIN", "FIREBASE_PROJECT_ID",
                               "FIREBASE_APP_ID")}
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
    for path in ("/", "/main.js", "/api/services.js", "/auth/auth.js", "/components/table/data-table.js",
                 "/pages/shared.js"):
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
    bank = post("bank", "/banks", {"name": "  BDO  ", "icon": "briefcase"})
    check("bank name is trimmed", bank["name"] == "BDO", bank)
    status, _, body = call("POST", "/banks", {"name": "bdo"})
    check("a bank name is used once per user", status == 422, body)
    check("the error names its field", "name" in body.get("errors", {}), body)
    status, _, body = call("PATCH", f"/banks/{bank['id']}", {"name": "BPI"})
    check("update bank", status == 200 and body["name"] == "BPI" and body["icon"] == "briefcase", body)
    status, _, body = call("GET", f"/banks/{bank['id']}")
    check("read bank", status == 200 and body["name"] == "BPI", body)
    status, _, body = call("GET", "/banks/paged?search=bp&sort_by=name")
    check("search banks", status == 200 and body["total"] == 1, body)
    status, _, body = call("GET", "/banks/paged?sort_by=nope")
    check("banks reject an unknown sort", status == 422, body)
    linked = post("card with bank", "/cards", {"budget_id": budget["id"], "bank_id": bank["id"], "name": "Fare"})
    check("card keeps its bank", linked["bank_id"] == bank["id"], linked)
    check("card balance starts at 0", float(linked["balance"]) == 0, linked)
    for value in ("0", "250.75"):
        status, _, body = call("PATCH", f"/cards/{linked['id']}", {"balance": value})
        check(f"balance {value} accepted", status == 200 and float(body["balance"]) == float(value), body)
    status, _, body = call("PATCH", f"/cards/{linked['id']}", {"balance": "-0.01"})
    check("negative balance refused", status == 422, body)
    status, _, body = call("GET", "/cards/paged?search=Fare")
    check("card lists its bank name", body["items"][0]["bank_name"] == "BPI", body)
    status, _, body = call("PATCH", f"/cards/{linked['id']}", {"bank_id": None})
    check("unlink bank", status == 200 and body["bank_id"] is None, body)
    status, _, body = call("PATCH", f"/cards/{linked['id']}", {"bank_id": str(uuid.uuid4())})
    check("unknown bank refused", status == 404, body)
    call("PATCH", f"/cards/{linked['id']}", {"bank_id": bank["id"]})
    status, _, body = call("DELETE", f"/banks/{bank['id']}")
    check("delete bank", status == 204, body)
    status, _, body = call("GET", f"/banks/{bank['id']}")
    check("deleted bank is gone", status == 404, body)
    status, _, body = call("POST", "/categories", {"name": "Home"})
    check("create a category", status == 201, body)
    status, _, body = call("GET", f"/cards/{linked['id']}")
    check("its card stays, without a bank", status == 200 and body["bank_id"] is None, body)
    post("transaction", "/transactions",
         {"description": "Rice", "amount": "120.50", "type": "expense", "category": "Food"})
    check("ids are GUIDs", str(uuid.UUID(budget["id"])) == budget["id"], budget["id"])

    # A card expense takes the money from the card, its bank and its budget.
    wallet = post("bank with a balance", "/banks", {"name": "GCash", "balance": "500.00"})
    call("PATCH", f"/cards/{linked['id']}", {"bank_id": wallet["id"]})
    jeep = {"description": "Jeep", "amount": "50.75", "type": "expense", "category": "Food",
            "card_id": linked["id"]}
    paid = post("spend from a card", "/transactions", jeep)
    check("a card expense records its bank and budget",
          (paid["bank_id"], paid["budget_id"]) == (wallet["id"], budget["id"]), paid)

    def available():
        sources = call("GET", "/transactions/sources")[2]
        return {x["id"]: float(x["available"]) for x in sources["cards"] + sources["banks"]}

    left = available()
    check("spending reduces the card and the bank", (left[linked["id"]], left[wallet["id"]]) == (200, 449.25), left)
    status, _, body = call("POST", "/transactions", {**jeep, "amount": "200.01"})
    check("can't spend more than the card has", status == 422 and "amount" in body.get("errors", {}), body)
    status, _, body = call("GET", "/budgets/paged?search=Food&sort_by=left")
    check("spending reduces the budget", float(body["items"][0]["left"]) == 4949.25, body)
    check("delete the card expense", call("DELETE", f"/transactions/{paid['id']}")[0] == 204)
    left = available()
    check("deleting it gives the money back", (left[linked["id"]], left[wallet["id"]]) == (250.75, 500), left)

    debtor = post("debtor", "/debtors",
                  {"first_name": " Ana ", "last_name": "Cruz", "contact_no": "0917 123 4567"})
    check("debtor names are trimmed", debtor["first_name"] == "Ana", debtor)
    status, _, body = call("PATCH", f"/debtors/{debtor['id']}", {"contact_no": None})
    check("clear a debtor's number", status == 200 and body["contact_no"] is None, body)
    status, _, body = call("POST", "/debtors", {"first_name": "Ana", "last_name": "Cruz", "contact_no": "call me"})
    check("a bad contact number is refused", status == 422, body)
    status, _, body = call("GET", "/debtors/paged?search=cru&sort_by=last_name")
    check("search debtors", status == 200 and body["total"] == 1, body)
    status, _, body = call("PATCH", f"/debtors/{debtor['id']}",
                           {"email": "ana@example.com", "relative": "Ben", "payment_method": "cash"})
    check("a debtor's email, relative and payment method",
          (body.get("email"), body.get("relative"), body.get("payment_method")) == ("ana@example.com", "Ben", "cash"), body)
    status, _, body = call("PATCH", f"/debtors/{debtor['id']}", {"email": "nope"})
    check("a bad email is refused", status == 422, body)
    debt = post("debt", "/debts", {"debtor_id": debtor["id"], "amount": "500.00",
                                   "borrowed_date": "2026-12-01", "description": "Tuition"})
    check("a debt names its debtor and starts unpaid",
          (debt["debtor_name"], debt["status"]) == ("Ana Cruz", "unpaid"), debt)
    status, _, body = call("PATCH", f"/debts/{debt['id']}", {"status": "paid"})
    check("mark a debt paid", status == 200 and body["status"] == "paid", body)
    status, _, body = call("GET", "/debts/paged?search=ana&status=paid&sort_by=debtor")
    check("search and filter debts", status == 200 and body["total"] == 1, body)
    status, _, body = call("POST", "/debts", {"debtor_id": str(uuid.uuid4()), "amount": "1",
                                              "borrowed_date": "2026-12-01", "description": "x"})
    check("a debt needs one of your debtors", status == 404, body)
    status, _, body = call("GET", "/debtors/options")
    check("debtor options", status == 200 and body[0]["first_name"] == "Ana", body)
    check("delete debtor", call("DELETE", f"/debtors/{debtor['id']}")[0] == 204)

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
    status, _, body = call("GET", "/auth/firebase-config")
    check("Google sign-in is off without Firebase settings", status == 200 and body == {"config": None}, body)
    status, _, body = call("POST", "/auth/google", {"id_token": "x"})
    check("and its endpoint is not there", status == 404, body)
    status, _, body = call("GET", "/reports/expenses/pdf?tz_offset_minutes=480")
    check("expense PDF", status == 200 and body[:4] == b"%PDF", status)
    status, head, body = call("GET", "/reports/expenses/csv?tz_offset_minutes=480")
    text = body.decode("utf-8-sig")
    check("expense CSV", status == 200 and head.get("content-type", "").startswith("text/csv")
          and text.startswith("Date,Description,Category,Amount (PHP)") and ",Rice,Food,120.50" in text, text)
    status, _, body = call("GET", "/reports/expenses/csv?report=category")
    check("category CSV", status == 200 and b"Category,Expenses,Share (%),Amount (PHP)" in body, body)

    status, _, _ = call("GET", "/roles/paged")
    check("admin pages refused before admin", status == 403, status)
    granted = subprocess.run([sys.executable, "grant_admin.py", email], cwd=SERVER, capture_output=True,
                             text=True, env={**CLEAN, "DATABASE_URL": DB})
    check("grant_admin", granted.returncode == 0, granted.stderr[-500:])
    for path in ("/roles/paged", "/accounts/paged"):
        status, _, body = call("GET", path)
        check(f"GET {path}", status == 200, body)

    reply = post("forgot password", "/auth/forgot-password", {"email": email}, expected=200)
    check("production never returns the reset token", "reset_token" not in reply, reply)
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


def check_user_management():
    """Users, roles, per-page permissions, soft delete and the page listener."""
    global access, cookie
    access = cookie = None

    def register(name, ip):
        email, password = f"{name}@example.com", secrets.token_urlsafe(16)
        status, _, body = call("POST", "/users", {"first_name": name, "last_name": "Test",
                                                  "email": email, "password": password},
                               headers={"CF-Connecting-IP": ip})
        check(f"register {name}", status == 201, body)
        return email, password

    def sign_in(email, password):
        return call("POST", "/auth/login", form={"username": email, "password": password},
                    headers={"CF-Connecting-IP": "203.0.113.40"})

    def token_for(email, password):
        return sign_in(email, password)[2].get("access_token")

    def as_user(token, method, path, body=None):
        global access
        access = token
        status, _, result = call(method, path, body)
        return status, result

    admin_email, admin_password = register("boss", "203.0.113.41")
    granted = subprocess.run([sys.executable, "grant_admin.py", admin_email], cwd=SERVER,
                             capture_output=True, text=True, env={**CLEAN, "DATABASE_URL": DB})
    check("grant_admin for user management", granted.returncode == 0, granted.stderr[-500:])
    admin = token_for(admin_email, admin_password)

    def boss(method, path, body=None):
        return as_user(admin, method, path, body)

    html = (SERVER.parent / "client" / "index.html").read_text(encoding="utf-8")
    in_client = set(re.findall(r'data-view="([a-z]+)"', html))
    in_server = {p["key"] for p in boss("GET", "/pages/paged?page_size=100")[1]["items"]}
    check("every page in the client is registered", in_client == in_server, in_client ^ in_server)

    # A new account has the User role: every ordinary page, no admin page.
    newcomer = token_for(*register("newcomer", "203.0.113.42"))
    mine = as_user(newcomer, "GET", "/users/me/access")[1]
    check("User role opens the ordinary pages",
          mine["role"] == "User" and set(mine["permissions"]) ==
          {"dashboard", "analytics", "transactions", "recurring", "categories", "budgets", "cards",
           "banks", "debtors", "debts", "goals", "profile"}, mine)
    codes = [as_user(newcomer, "GET", p)[0] for p in
             ("/accounts/paged", "/roles/paged", "/roles/options", "/pages/paged",
              "/audit-logs/paged", "/expenses/paged", "/expenses/summary", "/expenses/csv",
              "/expenses/pdf")]
    check("User role can't open admin pages", codes == [403] * 9, codes)

    # Categories belong to their owner, and a budget can limit what is spent on one.
    def mine_(method, path, body=None):
        return as_user(newcomer, method, path, body)

    status, options = mine_("GET", "/categories/options")
    names = {c["name"]: c["id"] for c in options}
    check("a new user has the usual categories", status == 200 and "Food" in names and len(names) == 7, options)
    status, pets = mine_("POST", "/categories", {"name": " Pets "})
    check("create my category", status == 201 and pets["name"] == "Pets", pets)
    codes = [mine_("POST", "/categories", {"name": name})[0] for name in ("pets", "   ", "x" * 51)]
    check("a category name must be new, filled in and short", codes == [422] * 3, codes)
    codes = [boss("PATCH", f"/categories/{pets['id']}", {"name": "Mine"})[0],
             boss("DELETE", f"/categories/{pets['id']}")[0]]
    check("someone else's category is not found", codes == [404, 404], codes)

    status, budget = mine_("POST", "/budgets", {"name": "Home", "current_amount": "5000"})
    status, body = mine_("PUT", f"/budgets/{budget['id']}/limits/{pets['id']}", {"amount": "100"})
    check("set a category limit", status == 204, body)
    codes = [boss("GET", f"/budgets/{budget['id']}/limits")[0],
             boss("PUT", f"/budgets/{budget['id']}/limits/{pets['id']}", {"amount": "1"})[0],
             mine_("PUT", f"/budgets/{budget['id']}/limits/{pets['id']}", {"amount": "0"})[0]]
    check("limits are the owner's, and above zero", codes == [404, 404, 422], codes)

    spend = {"description": "Kibble", "amount": "80", "type": "expense", "category": "pets",
             "budget_id": budget["id"], "transaction_date": date.today().isoformat()}
    status, kibble = mine_("POST", "/transactions", spend)
    check("an expense within the limit", status == 201 and kibble["budget_name"] == "Home"
          and kibble["category"] == "Pets", kibble)
    status, body = mine_("POST", "/transactions", {**spend, "amount": "20.01"})
    check("an expense over the limit shows the error on the amount",
          status == 422 and "limit" in body["errors"]["amount"], body)
    status, body = mine_("PATCH", f"/transactions/{kibble['id']}", {"amount": "101"})
    check("an edit over the limit is refused", status == 422, body)
    status, body = mine_("GET", f"/budgets/{budget['id']}/limits")
    check("the budget shows what's left", status == 200 and body[0]["spent"] == "80.00"
          and body[0]["remaining"] == "20.00", body)

    status, old = mine_("POST", "/transactions", {**spend, "budget_id": None,
                                                 "transaction_date": "2020-02-03"})
    check("a past transaction date is kept", status == 201 and old["transaction_date"].startswith("2020-02-03"), old)
    codes = [mine_("POST", "/transactions", {**spend, **change})[0] for change in
             ({"transaction_date": "2999-01-01"}, {"category": "Nope"}, {"type": "income"})]
    check("no future date, unknown category or income from a budget", codes == [422] * 3, codes)
    status, body = boss("POST", "/transactions", {**spend, "category": "Food"})
    check("someone else's budget is not found", status == 404, body)

    mine_("PATCH", f"/categories/{pets['id']}", {"name": "Animals"})
    status, body = mine_("GET", "/transactions/paged?search=Kibble")
    check("renaming a category renames it on transactions",
          {r["category"] for r in body["items"]} == {"Animals"}, body)
    status, body = mine_("DELETE", f"/categories/{pets['id']}")
    status2, listed = mine_("GET", "/transactions/paged?search=Kibble")
    check("deleting a category keeps the history", status == 204 and listed["total"] == 2, listed)
    mine_("DELETE", "/transactions")
    mine_("DELETE", f"/budgets/{budget['id']}")

    # The admin sees every user's expenses, and only expenses.
    for who, amount, kind in ((newcomer, "120.50", "expense"), (newcomer, "900.00", "income"),
                              (admin, "30.00", "expense")):
        as_user(who, "POST", "/transactions", {"description": "tracked-spend", "amount": amount,
                                               "type": kind, "category": "Food"})
    status, body = boss("GET", "/expenses/paged?search=tracked-spend&sort_by=amount")
    rows = [(r["user_email"], r["amount"]) for r in body["items"]] if status == 200 else body
    check("admin sees everyone's expenses",
          status == 200 and [amount for _, amount in rows] == ["30.00", "120.50"]
          and rows[0][0] == admin_email and rows[1][0] != admin_email, rows)
    spender = body["items"][1]["user_id"]
    for file_format, start in (("csv", b"Date,User,Email,Description,Category,Amount (PHP)"),
                               ("pdf", b"%PDF-")):
        status, file = boss("GET", f"/expenses/{file_format}?search=tracked-spend")
        check(f"admin exports expenses as {file_format}",
              status == 200 and start in file[:200], (status, file[:80]))
    status, body = boss("GET", f"/expenses/paged?user_id={spender}&search=tracked-spend")
    check("filter expenses by user", status == 200 and body["total"] == 1, body)
    status, body = boss("GET", "/expenses/summary")
    check("expense totals", status == 200 and float(body["this_month"]) >= 150.5
          and float(body["total"]) >= float(body["this_month"]) and "Food" in body["categories"]
          and spender in [u["id"] for u in body["users"]], body)

    # A new role can do nothing until it is given permissions.
    status, role = boss("POST", "/roles", {"name": "Viewer", "description": "Looks only"})
    check("create role", status == 201, role)
    status, body = boss("POST", "/roles", {"name": "viewer", "description": "Again"})
    check("role names are unique", status == 422, body)
    status, person = boss("POST", "/accounts", {"first_name": "Vee", "last_name": "Test",
                                                "email": "Viewer@Example.com",
                                                "password": "temporary-pass-1", "role_id": role["id"]})
    check("admin creates a user with a role",
          status == 201 and person["role"] == "Viewer" and person["email"] == "viewer@example.com",
          person)
    status, body = boss("POST", "/accounts", {"first_name": "Vee", "last_name": "Again",
                                              "email": "viewer@example.com",
                                              "password": "temporary-pass-1", "role_id": role["id"]})
    check("an email is used once", status == 422, body)
    viewer = token_for("viewer@example.com", "temporary-pass-1")

    def vee(method, path, body=None):
        return as_user(viewer, method, path, body)

    mine = vee("GET", "/users/me/access")[1]
    check("a new role opens only the profile", list(mine["permissions"]) == ["profile"], mine)

    # With no permissions, every data route refuses. New routes are caught by this too.
    document = boss("GET", "/openapi.json")[1]
    prefixes = ("/transactions", "/budgets", "/cards", "/banks", "/recurring", "/goals", "/analytics",
                "/reports", "/accounts", "/roles", "/pages", "/audit-logs")
    open_routes = []
    for path, operations in document["paths"].items():
        if not path.startswith(prefixes) or path in ("/recurring/process", "/pages/{key}/visit"):
            continue
        for method in operations:
            code = vee(method.upper(), re.sub(r"\{[a-z_]+\}", "1", path))[0]
            if code != 403:
                open_routes.append((method, path, code))
    check("every data route needs a permission", not open_routes, open_routes)

    def grant(permissions, role_id=None):
        return boss("PUT", f"/roles/{role_id or role['id']}/permissions", {"permissions": permissions})

    status, body = grant({"transactions": ["view"], "budgets": ["create"]})
    check("set permissions", status == 204, body)
    mine = vee("GET", "/users/me/access")[1]["permissions"]
    check("another action brings view with it",
          mine["transactions"] == ["view"] and mine["budgets"] == ["view", "create"], mine)

    spend = {"description": "Tea", "amount": "20.00", "type": "expense", "category": "Food"}
    codes = [vee("GET", "/transactions/paged")[0], vee("POST", "/transactions", spend)[0],
             vee("GET", "/goals/paged")[0]]
    check("view allows reading, not adding, and only that page", codes == [200, 403, 403], codes)
    grant({"transactions": ["view", "create"]})
    status, body = vee("POST", "/transactions", spend)
    check("a new permission applies at once", status == 201, body)
    check("pages left out of an update keep theirs", vee("GET", "/budgets/paged")[0] == 200)

    for bad in ({"accounts": ["view"]}, {"profile": ["view"]}, {"nowhere": ["view"]},
                {"dashboard": ["create"]}):
        status, body = grant(bad)
        check(f"can't grant {bad}", status == 422, (status, body))
    ids = {r["name"]: r["id"] for r in boss("GET", "/roles/paged?page_size=100")[1]["items"]}
    check("Admin's permissions are fixed", grant({"goals": []}, ids["Admin"])[0] == 422)
    codes = [boss("DELETE", f"/roles/{ids[name]}")[0] for name in ("Admin", "User")]
    check("built-in roles can't be deleted", codes == [422, 422], codes)
    status, body = boss("PATCH", f"/roles/{ids['User']}", {"name": "Member"})
    check("built-in roles can't be renamed", status == 422, body)

    # Soft delete a page, then restore it.
    pages = {p["key"]: p for p in boss("GET", "/pages/paged?page_size=100")[1]["items"]}
    codes = [boss("DELETE", f"/pages/{pages[k]['id']}")[0] for k in ("accounts", "pages", "profile")]
    check("locked pages can't be deleted", codes == [422] * 3, codes)
    status, body = boss("DELETE", f"/pages/{pages['transactions']['id']}")
    check("soft delete a page", status == 204, body)
    codes = [vee("GET", "/transactions")[0], boss("GET", "/transactions")[0]]
    check("a deleted page is closed to everyone", codes == [403, 403], codes)
    check("and is gone from their access",
          "transactions" not in boss("GET", "/users/me/access")[1]["permissions"])
    status, body = boss("POST", f"/pages/{pages['transactions']['id']}/restore")
    check("restore a page", status == 204 and vee("GET", "/transactions")[0] == 200, body)

    # The page listener records what is opened, including what was refused.
    status, body = vee("POST", "/pages/goals/visit")
    check("a visit answers with the access", status == 200 and "goals" not in body["permissions"], body)
    vee("POST", "/pages/transactions/visit")
    check("unknown page", vee("POST", "/pages/nowhere/visit")[0] == 404)
    seen = {p["key"]: p for p in boss("GET", "/pages/paged?page_size=100")[1]["items"]}
    check("only allowed visits are counted",
          seen["transactions"]["visits"] == 1 and seen["transactions"]["last_opened"]
          and seen["goals"]["visits"] == 0, (seen["transactions"], seen["goals"]))

    # Soft delete a role, then restore it.
    status, body = boss("DELETE", f"/roles/{role['id']}")
    check("soft delete a role", status == 204, body)
    codes = [vee("GET", "/transactions")[0], vee("GET", "/users/me")[0]]
    check("its accounts lose access but stay signed in", codes == [403, 200], codes)
    status, body = boss("POST", f"/roles/{role['id']}/restore")
    check("restore a role", status == 204 and vee("GET", "/transactions")[0] == 200, body)

    # One active role per name: a deleted role's name is free again.
    body_of = {"name": "Temp", "description": "Short lived"}
    first = boss("POST", "/roles", body_of)[1]
    boss("DELETE", f"/roles/{first['id']}")
    status, second = boss("POST", "/roles", {**body_of, "name": "temp"})
    check("a deleted role's name can be used again", status == 201 and second["id"] != first["id"], second)
    status, body = boss("POST", "/roles", body_of)
    check("but not while a role with it is active", status == 422 and "name" in body["errors"], body)
    status, body = boss("POST", f"/roles/{first['id']}/restore")
    check("nor by restoring the old one", status == 422, body)
    boss("DELETE", f"/roles/{second['id']}")
    check("restore works once the name is free", boss("POST", f"/roles/{first['id']}/restore")[0] == 204)

    # Assign another role.
    status, body = boss("PATCH", f"/accounts/{person['id']}", {"role_id": ids["User"]})
    check("assign a role", status == 200 and body["role"] == "User"
          and vee("GET", "/goals/paged")[0] == 200, body)
    status, body = boss("PATCH", f"/accounts/{person['id']}", {"password": "another-pass-1"})
    check("an admin can't set an existing password", status == 422, body)
    status, body = boss("PATCH", f"/accounts/{person['id']}", {"email": admin_email})
    check("can't take another account's email", status == 422, body)

    me = boss("GET", "/users/me")[1]
    status, body = boss("PATCH", f"/accounts/{me['id']}", {"role_id": ids["User"]})
    check("can't change your own role", status == 422, body)
    check("can't delete yourself", boss("DELETE", f"/accounts/{me['id']}")[0] == 422)

    # Soft delete an account, then restore it.
    status, body = boss("DELETE", f"/accounts/{person['id']}")
    codes = [vee("GET", "/users/me")[0], sign_in("viewer@example.com", "temporary-pass-1")[0]]
    check("a deleted account is locked out", status == 204 and codes == [401, 401], (status, codes))
    status, body = boss("PATCH", f"/accounts/{person['id']}", {"first_name": "Gone"})
    check("a deleted account can't be edited", status == 404, body)
    status, body = boss("POST", f"/accounts/{person['id']}/restore")
    check("restore an account",
          status == 204 and sign_in("viewer@example.com", "temporary-pass-1")[0] == 200, body)
    # The audit log: newest first, searchable, and secrets already redacted.
    status, body = boss("GET", "/audit-logs/paged?page_size=100")
    ids = [row["id"] for row in body["items"]] if status == 200 else []
    check("audit logs are listed newest first",
          status == 200 and len(ids) > 1 and ids == sorted(ids, reverse=True), (status, ids[:5]))
    status, body = boss("GET", "/audit-logs/paged?sort_by=date&page_size=100")
    ids = [row["id"] for row in body["items"]]
    check("audit logs sort oldest first", status == 200 and ids == sorted(ids), ids[:5])
    status, body = boss("GET", "/audit-logs/paged?search=/accounts&page_size=100")
    paths = [row["payload"]["path"] for row in body["items"]]
    check("search audit logs", status == 200 and paths and all("/accounts" in p for p in paths),
          paths[:5])
    check("audit logs hold no passwords", "temporary-pass-1" not in json.dumps(body), body)
    def logged(search):
        found = boss("GET", f"/audit-logs/paged?search={search}&page_size=100")[1]["items"]
        return [(r["payload"]["method"], r["payload"]["path"], r["sent_by_email"]) for r in found]

    def check_logged(name, row, search):
        # A row is written just after its request is answered, so it may take a moment to show.
        for _ in range(20):
            rows = logged(search)
            if row in rows:
                break
            time.sleep(0.1)
        check(name, row in rows, rows[:5])

    sign_in(admin_email, admin_password)
    call("POST", "/auth/logout")
    cookie = None
    for name, path in (("login", "/auth/login"), ("logout", "/auth/logout")):
        check_logged(f"{name} is logged with who did it", ("POST", path, admin_email), path)
    check_logged("views are logged", ("GET", "/roles/paged", admin_email), "/roles/paged")
    access = None
    call("POST", "/auth/forgot-password", {"email": admin_email},
         headers={"CF-Connecting-IP": "203.0.113.44"})
    check_logged("forgot password is logged", ("POST", "/auth/forgot-password", None),
                 "forgot-password")
    access = None
    call("GET", "/health?unlogged=1")
    check("views without signing in are not logged", not logged("unlogged"), logged("unlogged"))
    check("audit logs reject an unknown sort",
          boss("GET", "/audit-logs/paged?sort_by=nope")[0] == 422)
    for path in ("/roles/pdf", "/accounts/pdf"):
        status, body = boss("GET", path)
        check(f"GET {path}", status == 200 and body[:4] == b"%PDF", status)
    for path, header in (("/roles/csv", b"Role,Description,Created,Status"),
                         ("/accounts/csv", b"Name,Email,Role,Created,Status")):
        status, body = boss("GET", path)
        check(f"GET {path}", status == 200 and header in body, body[:200])
    # Every sortable column, both ways, and a start date.
    columns = {"accounts": "name email role date status", "roles": "name description date status",
               "pages": "name visits last_opened status date",
               "audit-logs": "date user action request result",
               "expenses": "date description category amount user",
               "transactions": "date description category type amount",
               "cards": "name budget bank share amount balance", "budgets": "name amount spent left date",
               "banks": "name date balance", "debtors": "first_name last_name contact_no email relative payment_method date updated",
               "debts": "debtor date description amount status", "recurring": "description frequency next_run_date amount", "categories": "name date",
               "goals": "name target_amount target_date"}
    broken = []
    for path, names in columns.items():
        for name in ["", *names.split()]:
            for direction in ("asc", "desc"):
                query = f"sort_by={name}&sort_dir={direction}&date_from=2000-01-01"
                status = boss("GET", f"/{path}/paged?{query}&tz_offset_minutes=480")[0]
                if status != 200:
                    broken.append((path, name, direction, status))
    check("every column sorts both ways", not broken, broken[:5])
    for path in columns:
        status, body = boss("GET", f"/{path}/paged?date_from=2100-01-01")
        if status != 200 or body["total"] != 0:
            broken.append((path, status, body))
    check("a start date leaves out earlier rows", not broken, broken[:3])
    newest = boss("GET", "/audit-logs/paged?sort_dir=desc")[1]["items"]
    check("descending without a column is newest first",
          [r["id"] for r in newest] == sorted((r["id"] for r in newest), reverse=True), newest[:2])

    check("role options still answer", boss("GET", "/roles/options")[0] == 200)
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


def check_reset_code():
    """Resetting with the owner's code, on a server that has one (the main run's has none)."""
    global access, cookie
    access = cookie = None
    code, email = secrets.token_urlsafe(24), "code@example.com"

    def forgot(address, **extra):
        status, _, body = call("POST", "/auth/forgot-password", {"email": address, **extra})
        return status, body

    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "main:app", "--port", str(PORT)], cwd=SERVER,
        env={**PRODUCTION, "PASSWORD_RESET_CODE": code}, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(60):
            try:
                call("GET", "/health")
                break
            except OSError:
                time.sleep(0.5)
        status, _, body = call("GET", "/auth/reset-options")
        check("the code is asked for", status == 200 and body == {"code_required": True}, body)
        call("POST", "/users", {"first_name": "Re", "last_name": "Set", "email": email,
                                "password": secrets.token_urlsafe(16)})
        status, body = forgot(email)
        check("no code, no token", status == 422 and "reset_token" not in body, body)
        status, body = forgot(email, reset_code="x" * 32)
        check("wrong code, no token", status == 422 and "reset_token" not in body, body)
        status, body = forgot("nobody@example.com", reset_code=code)
        check("right code, unknown email", status == 200 and "reset_token" not in body, body)
        status, body = forgot(email, reset_code=code)
        check("right code returns a token", status == 200 and body.get("reset_token"), body)
        password = secrets.token_urlsafe(16)
        status, _, body = call("POST", "/auth/reset-password",
                               {"token": body.get("reset_token", "-"), "new_password": password})
        check("that token sets a new password", status == 200, body)
        status, _, body = call("POST", "/auth/login", form={"username": email, "password": password})
        check("sign in with it", status == 200, status)
        query = ("import sys; from sqlalchemy import text; from database import SessionLocal; "
                 "print(SessionLocal().scalar(text('select count(*) from audit_logs where "
                 "cast(payload as text) like :code'), {'code': '%' + sys.argv[1] + '%'}))")
        found = subprocess.run([sys.executable, "-c", query, code], cwd=SERVER, capture_output=True,
                               text=True, env={**CLEAN, "DATABASE_URL": PRODUCTION["DATABASE_URL"]})
        check("the code is not kept in the audit log", found.stdout.strip() == "0",
              found.stdout + found.stderr[-500:])
    finally:
        server.terminate()
        server.wait(timeout=20)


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
                check_user_management()
                check_rate_limits()
            except Exception as error:
                check("test run completed", False, repr(error))
            finally:
                server.terminate()
                server.wait(timeout=20)
        text = log_path.read_text(errors="replace")

        try:
            check_reset_code()
        except Exception as error:
            check("reset code checks completed", False, repr(error))

    check("reset link not written to the log",
          "reset-password=" not in text and "SMTP is not configured" in text, text[-500:])
    check("no server errors in the log", "Traceback" not in text, text[text.find("Traceback"):][:2000])
    print(f"\n{len(failures)} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
