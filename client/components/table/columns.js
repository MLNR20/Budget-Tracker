import { escapeHtml } from "../../core/dom.js";

// What a data table draws: the DataTables column definitions for our own `columns` and `actions`.

const resolve = (value, row) => (typeof value === "function" ? value(row) : value);

function actionButtons(actions, row) {
  return actions
    .filter((a) => (a.visible ? a.visible(row) : true))
    .map((a) => {
      const label = escapeHtml(resolve(a.label, row));
      const needs = a.needs ? ` data-needs="${a.needs}"` : "";
      return `<button type="button" class="btn-icon ml-1"${needs} data-action="${a.name}" data-id="${row.id}" aria-label="${label}" title="${label}"><i class="bi bi-${resolve(a.icon, row)}"></i></button>`;
    })
    .join("");
}

// `numberOf(row)` is the row's position in the whole list, counted from 1.
export function tableColumns({ columns, actions, numberOf }) {
  const rowActions = actions.filter((a) => !a.hidden); // hidden ones are drawn inside cells
  const result = columns.map((column) => ({
    title: escapeHtml(column.label),
    data: null,
    orderable: Boolean(column.sortKey),
    orderSequence: ["asc", "desc"], // a heading switches between the two
    className: column.align === "right" ? "cell-end" : "",
    render: (_data, _type, row) => column.render(row),
  }));
  result.unshift({
    title: "#",
    data: null,
    orderable: false,
    className: "cell-number",
    render: (_data, _type, row) => numberOf(row),
  });
  if (rowActions.length) {
    result.push({
      title: '<span class="sr-only">Actions</span>',
      data: null,
      orderable: false,
      className: "cell-actions",
      render: (_data, _type, row) => actionButtons(rowActions, row),
    });
  }
  return result;
}
