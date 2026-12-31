import { makeTypeable } from "../combobox.js";
import { tableColumns } from "./columns.js";
import { createTableToolbar } from "./toolbar.js";
import { element } from "../../core/dom.js";
import { onSearch } from "../../core/views.js";

// The DataTables library, fed one page at a time: fetching, drawing and the table's lifecycle.
// Its columns come from columns.js and the controls above it from toolbar.js.

// True when a search or filter is narrowing the list (decides which "empty" message to show).
const isFiltered = (query) =>
  Object.entries(query).some(
    ([key, value]) => value && !["page", "page_size", "sort_by", "sort_dir", "tz_offset_minutes"].includes(key)
  );

const LAST_PAGE = 1_000_000; // the server answers with the real last page
const PAGE_SIZES = [1, 2, 3, 4, 5, 6, 7, 8, 10, 25, 50, 100]; // "entries per page" on every table

/*
 * createDataTable(host, {
 *   fetchPage(query),         // -> { items, total, page }
 *   controls,                 // [{ name, type: "search" | "select", label, options }]
 *   pageSize,                 // rows it opens with; 10 unless given
 *   defaultDir,               // "desc" if the server lists newest first
 *   startDate,                // false hides the "Start date" filter, for rows without a date
 *   globalSearch,             // false for a second table on a view: the top bar searches the first
 *   onError,
 *   columns: [{ label, sortKey, align: "right", render(row) -> HTML }],
 *   actions: [{ name, label, icon, needs, visible(row), onClick(row, button) }],  // label/icon may be functions
 *   emptyText, filteredEmptyText,
 * })
 * A cell may hold its own button: <button data-action="name" data-id="${row.id}">.
 *
 * DataTables draws the table, search box, "per page" menu, sorting and pager (styled in
 * index.html); the server does the actual paging. Nothing is built or fetched until load().
 */
export function createDataTable(host, config) {
  const columns = config.columns;
  const actions = config.actions || [];
  const pageSize = config.pageSize || 10;

  let table = null; // the DataTables instance
  let rows = [];
  let before = 0; // rows on earlier pages, so the numbering carries on
  let query = {}; // what was last asked of the server
  let failed = false;
  let jumpTo = null; // a page to ask for instead of the one DataTables is on
  let generation = 0; // answers meant for a destroyed table are ignored

  const toolbar = createTableToolbar({
    controls: config.controls,
    startDate: config.startDate,
    usualDirection: config.defaultDir,
    onChange: () => table.draw(), // back to the first page
    onReverse: () => {
      const direction = toolbar.reverse(query.sort_dir);
      // A sorted heading is reversed with it.
      const sorted = columns.findIndex((c) => c.sortKey === query.sort_by);
      if (query.sort_by) table.order([[sorted + 1, direction]]); // 0 is the "#" column
      table.draw();
    },
  });

  // DataTables asks for a page; translate the request for our API and hand the answer back.
  function fetchRows(request, done) {
    const mine = generation;
    const shownPage = Math.floor(request.start / request.length) + 1;
    const order = request.order[0];
    const column = order?.dir ? columns[order.column - 1] : null; // 0 is the "#" column
    const chosen = toolbar.params();
    const asked = {
      page: jumpTo ?? shownPage,
      page_size: request.length,
      search: request.search?.value.trim() || "",
      ...chosen,
      sort_by: column?.sortKey || null,
      sort_dir: column ? order.dir : chosen.sort_dir,
    };
    toolbar.showDirection(asked.sort_dir);
    jumpTo = null;
    query = asked;
    const outdated = () => mine !== generation || asked !== query;
    const answer = (items, total) =>
      done({ draw: request.draw, recordsTotal: total, recordsFiltered: total, data: items });

    config
      .fetchPage(asked)
      .then((result) => {
        if (outdated()) return;
        failed = false;
        rows = result.items;
        before = (result.page - 1) * asked.page_size;
        config.onError?.("");
        answer(result.items, result.total);
        // The server clamps a page past the end; bring the pager in line with it.
        if (result.page !== shownPage) {
          setTimeout(() => mine === generation && table.page(result.page - 1).draw(false));
        }
      })
      .catch((err) => {
        if (outdated() || err.message === "Unauthorized") return;
        failed = true;
        rows = [];
        answer([], 0);
        config.onError?.(err.message);
      });
  }

  function afterDraw() {
    const empty = host.querySelector("td.dt-empty");
    if (empty) {
      empty.textContent = failed
        ? "Couldn't load this list."
        : isFiltered(query)
          ? config.filteredEmptyText || "Nothing matches your search."
          : config.emptyText || "Nothing here yet.";
    }
    host.classList.toggle("table-empty", Boolean(empty)); // hides the pager
  }

  function build(position) {
    if (!window.DataTable) {
      host.textContent = "Couldn't load the table library. Check your connection and reload.";
      return;
    }
    const node = element("table");
    host.replaceChildren(node);
    const size = position?.page_size || pageSize;
    table = new window.DataTable(node, {
      serverSide: true,
      ajax: fetchRows,
      // Every table counts its rows 1, 2, 3… across pages.
      columns: tableColumns({ columns, actions, numberOf: (row) => before + rows.indexOf(row) + 1 }),
      order: [], // the server's default order until a heading is clicked
      orderMulti: false,
      autoWidth: false,
      searching: Boolean(toolbar.search),
      searchDelay: 300,
      pageLength: size,
      displayStart: position ? (position.page - 1) * size : 0,
      lengthMenu: PAGE_SIZES,
      drawCallback: afterDraw,
      // The search box (and any filters) on the left, "entries per page" on the right.
      layout: {
        topStart: [...(toolbar.search ? ["search"] : []), ...toolbar.elements()],
        topEnd: "pageLength",
        bottomStart: "info",
        bottomEnd: { paging: { firstLast: false } },
      },
      language: {
        search: "Search:",
        lengthMenu: "_MENU_ entries per page",
        info: "Showing _START_–_END_ of _TOTAL_",
        infoEmpty: "",
        infoFiltered: "",
        loadingRecords: "Loading…",
        paginate: {
          previous: '<i class="bi bi-chevron-left"></i>',
          next: '<i class="bi bi-chevron-right"></i>',
        },
        aria: { paginate: { previous: "Previous page", next: "Next page" } },
      },
    });
    host.querySelector(".dt-search input")?.setAttribute("aria-label", toolbar.search.label);
    const length = host.querySelector(".dt-length select");
    if (length) makeTypeable(length, { inputClass: "table-control w-20 pl-3 pr-8", wrapperClass: "relative" });
  }

  host.addEventListener("click", (e) => {
    const button = e.target.closest("[data-action]");
    if (!button || !host.contains(button)) return;
    const row = rows.find((r) => r.id === Number(button.dataset.id));
    if (row) actions.find((a) => a.name === button.dataset.action)?.onClick(row, button);
  });

  // The top bar's search. It looks through the whole list, so filters set earlier are cleared.
  function searchFor(text) {
    toolbar.clear();
    if (!table) build();
    table?.search(text).draw();
  }
  const view = host.closest('[id^="view-"]')?.id.slice("view-".length);
  if (view && toolbar.search && config.globalSearch !== false) onSearch(view, searchFor);

  return {
    // Fetch the current page again (building the table the first time).
    load() {
      if (table) table.ajax.reload(null, false);
      else build();
    },
    // Restore a position, e.g. { page: 2, page_size: 10 }.
    goTo(position) {
      if (!table) return build(position);
      table.page.len(position.page_size);
      table.page(position.page - 1).draw(false);
    },
    firstPage() {
      if (table) table.page(0).draw(false);
      else build();
    },
    // Drop search, filters and sort and show the end of the list (where a new item lands).
    showLast() {
      toolbar.clear();
      jumpTo = LAST_PAGE;
      if (!table) return build();
      table.search("");
      table.order([]);
      table.draw();
    },
    // Change filter values: results start again from the first page.
    setQuery(changes) {
      toolbar.set(changes);
      if (!table) return build();
      table.draw();
    },
    query: toolbar.values,
    // Everything last asked of the server: page, search, sort and filters.
    lastQuery: () => ({ ...query }),
    setOptions: toolbar.setOptions,
    // Remove the table entirely; the next load() starts clean.
    reset() {
      generation += 1;
      table?.destroy();
      table = null;
      toolbar.discard();
      rows = [];
      query = {};
      jumpTo = null;
      host.replaceChildren();
    },
  };
}
