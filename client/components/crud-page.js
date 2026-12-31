import { createDynamicForm } from "./dynamic-form.js";
import { createPage } from "./page.js";
import { createDataTable } from "./table/data-table.js";

/* ------------------------------------------------------------------ */
/* CRUD page template                                                  */
/* ------------------------------------------------------------------ */

/*
 * One layout for every list page: the page header (with the "New …" button) above a card holding
 * the data table and its pager. The add/edit form opens in a modal.
 *
 * createCrudPage(host, {
 *   title, description, addLabel,
 *   service,                  // { page(query), create(data), update(id, data), remove(id) }
 *   table: { columns, controls, pageSize, emptyText, filteredEmptyText },
 *   form(row),                // may be async; row is null for "new". Returns dynamic-form
 *                             // config plus an optional toPayload(values)
 *   confirmDelete(row),       // the question to ask before deleting
 *   actions,                  // extra row actions; onClick(row, page, button)
 *   headerActions,            // [{ label, icon, className, needs, onClick(page) }]
 *   permission,               // the page's key: add, edit and delete then need its permissions
 *   needs,                    // or one permission that all three need, e.g. "budgets:edit"
 *   parent,                   // { label, onClick }: the list this page was opened from
 *   editable(row), deletable(row),
 *   showNew: "first" | "last",// jump to where a created item appears (default: stay)
 *   onSaved(saved, row, page),// after a create (row is null) or an update
 *   onChanged(),              // after anything is created, updated or deleted
 * })
 */
export function createCrudPage(host, config) {
  const { header, body } = createPage(host, config);
  body.innerHTML = `
    <p data-part="error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
    <p data-part="info" class="mb-4 hidden rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status"></p>
    <dialog data-part="form" class="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl bg-white p-6 text-slate-800 shadow-xl backdrop:bg-slate-900/40"></dialog>
    <div data-part="table"></div>`;
  const part = (name) => host.querySelector(`[data-part="${name}"]`);

  let editingId = null;
  let formRequest = 0; // so a slow form() can't open over a newer one

  function showMessage(name, message) {
    part(name).textContent = message;
    part(name).classList.toggle("hidden", !message);
  }
  const showError = (message) => showMessage("error", message);
  const showInfo = (message) => showMessage("info", message);

  function closeForm() {
    formRequest += 1;
    editingId = null;
    part("form").replaceChildren();
    if (part("form").open) part("form").close();
  }

  function openModal(wide) {
    const dialog = part("form");
    dialog.classList.toggle("max-w-4xl", wide);
    dialog.classList.toggle("max-w-2xl", !wide);
    if (!dialog.open) dialog.showModal();
  }
  // Escape closes the modal; drop the form with it. (The event arrives late, so it is ignored
  // if another form has been opened meanwhile.)
  part("form").addEventListener("close", () => {
    if (!part("form").open && part("form").childElementCount) closeForm();
  });

  const needs = (action) => config.needs || (config.permission ? `${config.permission}:${action}` : undefined);

  // Put something that isn't a dynamic form (e.g. a grid of checkboxes) in the form area.
  function showPanel(node) {
    closeForm();
    showError("");
    showInfo("");
    part("form").append(node);
    openModal(false);
  }

  // Show any dynamic form in the modal (the add/edit form, or a page-specific one).
  function showForm(formConfig) {
    const hasIcons = formConfig.fields.some((f) => f.type === "icons");
    const form = createDynamicForm(part("form"), {
      cancelLabel: "Cancel",
      onCancel: closeForm,
      ...formConfig,
      // Beside the icons the inputs stack; otherwise they pair up.
      layout: hasIcons ? "grid content-start gap-4" : "grid gap-4 sm:grid-cols-2",
    });
    openModal(hasIcons);
    form.focus(formConfig.fields.find((f) => !f.disabled && f.type !== "icons")?.name);
    return form;
  }

  async function openForm(row = null) {
    closeForm();
    const request = formRequest;
    showError("");
    showInfo("");
    try {
      const formConfig = await config.form(row);
      if (request !== formRequest) return;
      editingId = row ? row.id : null;
      showForm({
        ...formConfig,
        onSubmit: async (values) => {
          const data = formConfig.toPayload ? formConfig.toPayload(values) : values;
          const saved = row
            ? await config.service.update(row.id, data)
            : await config.service.create(data);
          closeForm();
          if (!row && config.showNew === "first") table.firstPage();
          else if (!row && config.showNew === "last") table.showLast();
          else table.load();
          config.onSaved?.(saved, row, page);
          config.onChanged?.();
        },
      });
    } catch (err) {
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  // Run something a button asked for, showing any failure above the table.
  async function run(task) {
    showError("");
    try {
      await task();
    } catch (err) {
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  async function remove(row) {
    if (config.confirmDelete && !confirm(config.confirmDelete(row))) return;
    await run(async () => {
      await config.service.remove(row.id);
      if (editingId === row.id) closeForm();
      showInfo("");
      table.load();
      config.onChanged?.();
    });
  }

  const table = createDataTable(part("table"), {
    ...config.table,
    fetchPage: config.service.page,
    onError: showError,
    actions: [
      ...(config.actions || []).map((a) => ({
        ...a,
        onClick: (row, button) => run(() => a.onClick(row, page, button)),
      })),
      { name: "edit", label: "Edit", icon: "pencil", needs: needs("edit"), visible: config.editable, onClick: openForm },
      { name: "delete", label: "Delete", icon: "trash", needs: needs("delete"), visible: config.deletable, onClick: remove },
    ],
  });

  // An action with `items` is a dropdown of them.
  const onThisPage = (action) => ({ ...action, onClick: () => run(() => action.onClick(page)) });
  for (const action of config.headerActions || []) {
    const button = action.items
      ? header.addMenu({ ...action, items: action.items.map(onThisPage) })
      : header.addButton(onThisPage(action));
    if (action.needs) button.dataset.needs = action.needs;
  }
  const addButton = header.addButton({ label: config.addLabel, icon: "plus-lg", onClick: () => openForm() });
  if (needs("create")) addButton.dataset.needs = needs("create");

  const page = {
    table,
    load: () => table.load(),
    openForm,
    showForm,
    showPanel,
    closeForm,
    showError,
    showInfo,
    remove,
    reset() {
      closeForm();
      showError("");
      showInfo("");
      table.reset();
    },
  };
  return page;
}
