import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, element, escapeHtml } from "../core/dom.js";
import { PAGE_ACTIONS } from "../core/permissions.js";
import { onShow, onSignOut } from "../core/views.js";
import { badge, searchControl, exportActions } from "./shared.js";
import { PEOPLE_TABS, createdColumn, isActive, restoreAction, statusColumn } from "./users.js";

/* The Roles page and its permissions. */

/* A role's permissions: one row per page, one checkbox per action. */
const ACTION_LABELS = { view: "View", create: "Create", edit: "Edit", delete: "Delete" };

async function openPermissions(role, page) {
  const rows = await Services.roles.permissions(role.id);
  const panel = element("form", { noValidate: true });
  const cell = (row, action) =>
    row.actions.includes(action)
      ? `<input type="checkbox" class="size-4 rounded border-slate-300" data-page="${row.page}" data-grant="${action}"
           ${row.granted.includes(action) ? "checked" : ""} aria-label="${ACTION_LABELS[action]} ${escapeHtml(row.name)}" />`
      : `<span class="text-slate-300" title="Not used on this page">&ndash;</span>`;
  panel.innerHTML = `
    <h3 class="mb-1 text-lg font-semibold">Permissions for ${escapeHtml(role.name)}</h3>
    <p class="mb-3 text-sm text-slate-500">What people with this role can open and do. Everyone keeps their Profile; Users, Roles and Pages are for Admin only.</p>
    <div class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="text-slate-500">
          <tr><th class="py-2 pr-4 font-medium">Page</th>${PAGE_ACTIONS.map((a) => `<th class="px-4 py-2 text-center font-medium">${ACTION_LABELS[a]}</th>`).join("")}</tr>
        </thead>
        <tbody>${rows
          .map(
            (row) => `
          <tr class="border-t border-slate-200">
            <td class="py-2 pr-4 font-medium">${escapeHtml(row.name)} ${row.page_active ? "" : badge("Page deleted", "gray")}</td>
            ${PAGE_ACTIONS.map((a) => `<td class="px-4 py-2 text-center">${cell(row, a)}</td>`).join("")}
          </tr>`
          )
          .join("")}</tbody>
      </table>
    </div>
    <p data-part="permission-error" class="mt-3 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
    <div class="mt-3 flex gap-2">
      <button type="submit" class="btn-primary"><i class="bi bi-check-lg mr-1"></i>Save permissions</button>
      <button type="button" class="btn-secondary" data-action="cancel">Cancel</button>
    </div>`;

  // Nothing can be done on a page you can't open, so the boxes follow each other.
  panel.addEventListener("change", ({ target }) => {
    const boxes = [...panel.querySelectorAll(`input[data-page="${target.dataset.page}"]`)];
    if (target.dataset.grant === "view") {
      if (!target.checked) boxes.forEach((box) => (box.checked = false));
    } else if (target.checked) {
      boxes.find((box) => box.dataset.grant === "view").checked = true;
    }
  });
  panel.querySelector('[data-action="cancel"]').addEventListener("click", page.closeForm);
  panel.addEventListener("submit", async (e) => {
    e.preventDefault();
    const permissions = Object.fromEntries(
      rows.map((row) => [
        row.page,
        [...panel.querySelectorAll(`input[data-page="${row.page}"]:checked`)].map((box) => box.dataset.grant),
      ])
    );
    const submit = panel.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await Services.roles.setPermissions(role.id, permissions);
      page.closeForm();
    } catch (err) {
      submit.disabled = false;
      if (err.message === "Unauthorized") return;
      const error = panel.querySelector('[data-part="permission-error"]');
      error.textContent = err.message;
      error.classList.remove("hidden");
    }
  });
  page.showPanel(panel);
}

const BUILT_IN_ROLES = ["Admin", "User"]; // the server refuses to rename or delete these

const rolesPage = createCrudPage($("view-roles"), {
  title: "Roles",
  description: "Create roles and choose what each can do.",
  tabs: PEOPLE_TABS,
  addLabel: "New role",
  service: Services.roles,
  showNew: "last",
  headerActions: exportActions("roles"),
  table: {
    columns: [
      { label: "Role", sortKey: "name", render: (r) => `<span class="font-medium">${escapeHtml(r.name)}</span>` },
      { label: "Description", sortKey: "description", render: (r) => escapeHtml(r.description) },
      createdColumn,
      statusColumn,
    ],
    controls: [searchControl("Search roles")],
    emptyText: "No roles yet.",
  },
  editable: isActive,
  deletable: (r) => r.is_active && !BUILT_IN_ROLES.includes(r.name),
  actions: [
    {
      name: "permissions",
      label: "Permissions",
      icon: "key",
      visible: (r) => r.is_active && r.name !== "Admin", // Admin always has everything
      onClick: openPermissions,
    },
    restoreAction(Services.roles),
  ],
  form: (role) => ({
    title: role ? "Edit role" : "New role",
    submitLabel: role ? "Save changes" : "Create role",
    submitIcon: role ? "check-lg" : "plus-lg",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [
      {
        name: "name",
        label: "Name",
        maxLength: 50,
        required: true,
        requiredMessage: "Enter a role name.",
        value: role?.name,
        disabled: BUILT_IN_ROLES.includes(role?.name),
      },
      {
        name: "description",
        label: "Description",
        maxLength: 255,
        required: true,
        requiredMessage: "Say what the role is for.",
        value: role?.description,
      },
    ],
  }),
  onSaved: (saved, role, page) => {
    if (!role) page.showInfo(`"${saved.name}" can't open anything yet. Use its key button to give it permissions.`);
  },
  confirmDelete: (r) =>
    `Delete the "${r.name}" role? Anyone who has it loses access until you give them another or restore it.`,
});

// A deleted or restored page leaves or rejoins the sidebar at once.

onShow("roles", () => rolesPage.load());
onSignOut(() => rolesPage.reset());
