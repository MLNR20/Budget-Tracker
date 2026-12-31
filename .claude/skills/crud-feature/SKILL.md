---
name: crud-feature
description: Add a CRUD feature to the Budget Tracker (a new resource with list, create, edit and delete). Use whenever the user asks for a CRUD, a new module, a new resource or a new list page. Covers the entity, migration, generic repository, service, server-side validation, JWT-protected endpoints, role permissions, the DataTables page and tests.
---

# Add a CRUD feature

Every CRUD the user specifies gets all of the layers below. Copy the **Banks** slice; it is the smallest complete one.

## Decide first

Work these out from the request. Ask only if the answer changes the data model.

- **Fields**, their types, which are required, their limits, and what must be unique.
- **Who owns a row.** Normal data belongs to one user. Admin data is everyone's.
- **Admin or ordinary page.** Admin endpoints use role checks; ordinary ones use page permissions.

## Server (`server/`)

| Step | File | What |
|---|---|---|
| 1. Entity | `entities/<name>.py`, export in `entities/__init__.py` | Subclass `BaseEntity`. Owned rows get `user_id` with `ForeignKey("users.id", ondelete="CASCADE")`, indexed |
| 2. Migration | `migrations/versions/` | One revision per model change (below) |
| 3. Repository | `repositories/<name>_repository.py`, export in `__init__.py` | Subclass the generic `BaseRepository[Model]`. Set `model`, `sortable`, `searchable`, and `dated` if the list's date is not `date_created`. Add only the queries it lacks |
| 4. Schemas | `schemas/<name>.py`, export in `__init__.py` | `Create`, `Update`, `Response` |
| 5. Service | `services/<name>_service.py` | Business rules; page with `PaginationService(repository, Response)` |
| 6. Wiring | `dependencies.py` | `get_<name>_service` and a `<Name>Svc` alias |
| 7. Router | `routers/<name>s.py`, then `app.include_router` in `main.py` | Thin: call the service, nothing else |
| 8. Page | `services/page_registry.py` | One `PageSpec(key, name)` |

Keep the layers: routers never query the database, and services never import FastAPI.

**Ids are GUIDs.** `BaseEntity` supplies the `id`. Type every id as `uuid.UUID` (entities) or `UUID`
(schemas, services, routers), and in the client keep it as text: never `Number()` it.

### Validation happens on the server

The browser form's checks are for convenience. The server must enforce every rule by itself.

- **Shape** goes in the Pydantic schema: `Field(min_length=..., max_length=..., pattern=..., gt=0)`, and a `field_validator` that trims text and refuses blanks. Money is `Decimal` with `max_digits=12, decimal_places=2`.
- **Rules that need the database** (uniqueness, ownership of a referenced row, totals) go in the service: `raise BusinessRuleError("...", field="name")`, so the form shows it beside that input. A missing row is `NotFoundError`.
- `sortable` is the allow-list for `sort_by`. Never build SQL from request text.

### Every endpoint is protected

Login is the app's JWT bearer token. `CurrentUser` verifies it. No new route is left without it.

**Ordinary pages** check the page permission, and only ever touch the caller's rows:

```python
@router.get("/paged", response_model=Page[BankResponse], dependencies=[allow("banks:view")])
def page_banks(current_user: CurrentUser, service: BankSvc, paging: Paging):
    return service.page(current_user.id, paging)
```

Use `allow("<key>:view|create|edit|delete")` on each route. Look a row up by id **and** `user_id`, so another user's id answers 404.

**Admin endpoints** use role-based access control on the whole router, so a route added later can't miss it:

```python
router = APIRouter(prefix="/things", tags=["things"], dependencies=[Depends(require_admin)])
```

Take `AdminUser` when a handler needs the admin's account. Register the page with `admin_only=True`.

### Migration

`server/.env` points at the real database, so always name a scratch one first. From `server/`, in PowerShell (an empty value would be removed, and `.env` would win):

```powershell
$env:DATABASE_URL = "sqlite:///scratch.db"
venv\Scripts\python.exe -m alembic upgrade head
venv\Scripts\python.exe -m alembic revision --autogenerate -m "add things"
venv\Scripts\python.exe -m alembic upgrade head
venv\Scripts\python.exe -m alembic check
Remove-Item scratch.db; Remove-Item Env:DATABASE_URL
```

Read the generated file before keeping it: autogenerate misses renames and expression indexes. Never edit `migrations/baseline_schema.py` or a revision that has been deployed. See `server/migrations/README`.

## Client (`client/`)

The client is plain ES modules: import what you use, export what others need.

1. **Service:** in `api/services.js` add `things: resourceService("/things")`, and the singular name in `RECORD_NAMES` so success messages read well.
2. **Page:** `pages/<key>.js`, built with `createCrudPage` from `components/crud-page.js`. It draws the header, breadcrumbs, DataTables table (search, filters, sorting, page sizes, pager) and the add/edit modal. Don't hand-build any of these.
3. **Register it** in the same file: `onShow("<key>", () => thingsPage.load())` and `onSignOut(() => thingsPage.reset())` from `core/views.js`.
4. **Load it:** `import "./pages/<key>.js";` in `main.js`.
5. **Sidebar and view:** in `index.html` add a button with `data-view="<key>"` (admin pages inside `#admin-nav`) and `<section id="view-<key>" class="hidden"></section>`.

Rules for the page:

- Pass `permission: "<key>"` so add, edit and delete hide without it. This is cosmetic; the server check is the real one.
- `escapeHtml()` every value a `render` puts into HTML.
- A column is sortable only if its `sortKey` is in the repository's `sortable`.
- An export uses `exportActions(list)` from `pages/shared.js`, so it looks like the others. It needs a `ListReport` subclass registered in `services/reports/list_factory.py` and a `/{file_format}` route declared after the fixed paths.

## Tests

- `tests/unit_test.py`: service rules. The migration test there fails if a model has no revision.
- `tests/smoke_test.py`: create, list, edit and delete; another user gets 404; a bad value gets 422. Add an ordinary page's key to "User role opens the ordinary pages"; add admin paths to "User role can't open admin pages" and its count.

```powershell
server\venv\Scripts\python.exe -m unittest discover -s tests -p "unit_test.py"
```

The full `smoke_test.py` needs PostgreSQL and runs on GitHub.

## Before saying it's done

Run the app on a local database, sign in with the test accounts described in `server/.env.example`, and add, edit, search, sort and delete a row. For an admin feature, also confirm a normal user can't open it. Report what was checked and what wasn't.
