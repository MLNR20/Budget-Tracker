import { createPage } from "./page.js";
import { createDataTable } from "./table/data-table.js";

/* ------------------------------------------------------------------ */
/* Read-only table: a page header and a data table, with no add/edit   */
/* ------------------------------------------------------------------ */

/*
 * createReadOnlyTable(host, {
 *   title, description,
 *   fetchPage(query),         // -> { items, total, page }
 *   columns, controls, pageSize, emptyText, filteredEmptyText,    // as for createDataTable
 *   softDelete: { remove(id), restore(id), confirm(row), visible(row) },   // optional
 *   onPrint(query),           // optional: adds "Print PDF"; gets the table's search and sort
 * })
 * Rows can be searched, sorted and paged, but never added or edited. The only change possible,
 * and only when `softDelete` is given, is a soft delete: rows with `is_active` false are already
 * deleted and get a restore button instead (when `restore` is given).
 */
export function createReadOnlyTable(host, { title, description, softDelete, onPrint, ...tableConfig }) {
  const { header, body } = createPage(host, { title, description });
  body.innerHTML = `
    <p data-part="error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
    <div data-part="table"></div>`;
  const part = (name) => host.querySelector(`[data-part="${name}"]`);

  function showError(message) {
    part("error").textContent = message;
    part("error").classList.toggle("hidden", !message);
  }

  async function remove(row, button) {
    if (!confirm(softDelete.confirm(row))) return;
    button.disabled = true;
    showError("");
    try {
      await softDelete.remove(row.id);
      table.load();
    } catch (err) {
      button.disabled = false;
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  async function restore(row, button) {
    button.disabled = true;
    showError("");
    try {
      await softDelete.restore(row.id);
      table.load();
    } catch (err) {
      button.disabled = false;
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  const table = createDataTable(part("table"), {
    ...tableConfig,
    onError: showError,
    actions: softDelete
      ? [
          {
            name: "delete",
            label: "Delete",
            icon: "trash",
            visible: (row) => row.is_active && (softDelete.visible?.(row) ?? true),
            onClick: remove,
          },
          ...(softDelete.restore
            ? [
                {
                  name: "restore",
                  label: "Restore",
                  icon: "arrow-counterclockwise",
                  visible: (row) => !row.is_active,
                  onClick: restore,
                },
              ]
            : []),
        ]
      : [],
  });
  if (onPrint) {
    const button = header.addButton({
      label: "Print PDF",
      icon: "printer",
      className: "btn-export",
      onClick: async () => {
        button.disabled = true; // one file per click
        showError("");
        try {
          await onPrint(table.lastQuery());
        } catch (err) {
          if (err.message !== "Unauthorized") showError(err.message);
        } finally {
          button.disabled = false;
        }
      },
    });
  }

  return {
    load: () => table.load(),
    reset() {
      showError("");
      table.reset();
    },
  };
}
