import { makeTypeable } from "./combobox.js";
import { element, fillSelect } from "../core/dom.js";

/* ------------------------------------------------------------------ */
/* Pager and paged list: for pages of tiles (tables use DataTables)    */
/* ------------------------------------------------------------------ */

// 1 … 4 5 6 … 12
function pageNumbers(page, pages) {
  const wanted = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  return wanted.flatMap((n, i) => {
    const gap = n - (wanted[i - 1] ?? 0);
    if (gap === 2) return [n - 1, n]; // a gap of one page: show it rather than "…"
    return gap > 2 ? ["…", n] : [n];
  });
}

const pageSizeOptions = (sizes) => sizes.map((n) => ({ value: n, label: `${n} per page` }));

// compact: draw nothing while everything fits on the smallest page.
function renderPager(host, { page, pages, total, page_size, pageSizes, compact, onPage, onPageSize }) {
  const focused = host.contains(document.activeElement) ? document.activeElement.dataset.pager : null;
  host.replaceChildren();
  if (!total || (compact && total <= pageSizes[0])) return;

  const from = (page - 1) * page_size + 1;
  const to = Math.min(total, page * page_size);
  const bar = element("div", { className: "mt-4 flex flex-wrap items-center justify-between gap-3 text-sm" });
  bar.append(element("p", { className: "text-slate-500", text: `Showing ${from}–${to} of ${total}` }));

  const size = element("select", { className: "input !w-auto" });
  size.setAttribute("aria-label", "Items per page");
  size.dataset.pager = "size";
  fillSelect(size, pageSizeOptions(pageSizes));
  size.value = String(page_size);
  size.addEventListener("change", () => onPageSize(Number(size.value)));

  const nav = element("nav", { className: "flex items-center gap-1" });
  nav.setAttribute("aria-label", "Pagination");
  const button = (key, label, target, { active = false, disabled = false, html = "" } = {}) => {
    const node = element("button", {
      type: "button",
      className: `min-w-9 rounded-lg border px-2 py-1.5 transition disabled:cursor-default disabled:opacity-40 ${
        active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-600 enabled:hover:bg-slate-100"
      }`,
      disabled,
    });
    if (html) node.innerHTML = html;
    else node.textContent = label;
    node.setAttribute("aria-label", label);
    if (active) node.setAttribute("aria-current", "page");
    node.dataset.pager = key;
    node.addEventListener("click", () => onPage(target));
    return node;
  };

  nav.append(button("prev", "Previous page", page - 1, { disabled: page <= 1, html: '<i class="bi bi-chevron-left"></i>' }));
  for (const n of pageNumbers(page, pages)) {
    nav.append(
      n === "…"
        ? element("span", { className: "px-1 text-slate-400", text: n })
        : button(String(n), String(n), n, { active: n === page })
    );
  }
  nav.append(button("next", "Next page", page + 1, { disabled: page >= pages, html: '<i class="bi bi-chevron-right"></i>' }));

  const right = element("div", { className: "flex flex-wrap items-center gap-3" });
  right.append(size, nav);
  bar.append(right);
  host.append(bar);
  makeTypeable(size, { inputClass: "input pr-8", wrapperClass: "relative w-36" });
  if (focused) host.querySelector(`[data-pager="${focused}"]:enabled`)?.focus();
}

// Keeps the page position, fetches that page, draws it and the pager.
export function createPagedList({ fetchPage, render, pagerHost, pageSizes = [10, 25, 50], compact = false, onError }) {
  const initialQuery = () => ({ page: 1, page_size: pageSizes[0] });
  let query = initialQuery();
  let requestId = 0; // so a slow, older response can't overwrite a newer one

  async function load() {
    const id = ++requestId;
    try {
      const result = await fetchPage({ ...query });
      if (id !== requestId) return;
      query.page = result.page; // the server clamps a page past the end
      onError?.("");
      render(result);
      renderPager(pagerHost, {
        ...result,
        pageSizes,
        compact,
        onPage: (page) => {
          query.page = page;
          load();
        },
        onPageSize: (size) => {
          query = { page: 1, page_size: size };
          load();
        },
      });
    } catch (err) {
      if (id === requestId && err.message !== "Unauthorized") onError?.(err.message);
    }
  }

  return {
    load,
    reset() {
      requestId += 1; // ignore anything still in flight
      query = initialQuery();
      pagerHost.replaceChildren();
    },
  };
}

// Rows already loaded, put in order by one field. Rows without a value go last either way.
export function sortedRows(rows, key, direction) {
  const sign = direction === "desc" ? -1 : 1;
  const blank = (v) => v === null || v === undefined || v === "";
  return [...rows].sort((a, b) => {
    const [x, y] = [a[key], b[key]];
    if (blank(x) || blank(y)) return blank(x) - blank(y);
    return sign * (key === "amount" ? Number(x) - Number(y) : String(x).localeCompare(String(y)));
  });
}

// The same page shape the API returns, cut from an array that is already loaded.
export function pageOfArray(items, { page, page_size }) {
  const pages = Math.max(1, Math.ceil(items.length / page_size));
  const current = Math.min(page, pages);
  const start = (current - 1) * page_size;
  return { items: items.slice(start, start + page_size), total: items.length, page: current, page_size, pages };
}
