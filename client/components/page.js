import { element, escapeHtml } from "../core/dom.js";
import { showView } from "../core/navigation.js";

/* ------------------------------------------------------------------ */
/* Page header: title and subheader on the left, buttons on the right  */
/* ------------------------------------------------------------------ */

function createPageHeader(host, { title, description }) {
  const text = element("div", { className: "min-w-0 flex-[1_1_16rem]" });
  text.append(element("h2", { className: "text-2xl font-semibold", text: title }));
  if (description) {
    // 1.075rem is Tailwind's "small" size (0.875rem) plus 0.2rem.
    text.append(element("p", { className: "mt-2 text-[1.075rem] text-slate-500", text: description }));
  }
  const actions = element("div", { className: "flex flex-wrap justify-end gap-2" });
  const header = element("header", { className: "mb-5 flex flex-wrap items-start justify-between gap-3" });
  header.append(text, actions);
  host.replaceChildren(header);

  return {
    addButton({ label, icon, className = "btn-primary", onClick }) {
      const button = element("button", { type: "button", className });
      button.innerHTML = `<i class="bi bi-${escapeHtml(icon)} mr-1"></i>${escapeHtml(label)}`;
      button.addEventListener("click", onClick);
      actions.append(button);
      return button;
    },
    // One button that opens a list of actions: items are { label, icon, onClick }.
    addMenu({ label, icon, items }) {
      const menu = element("details", { className: "menu relative" });
      const toggle = element("summary", { className: "btn-export" });
      toggle.innerHTML = `<i class="bi bi-${escapeHtml(icon)} mr-1"></i>${escapeHtml(label)}<i class="bi bi-chevron-down ml-2 text-xs"></i>`;
      const list = element("div", { className: "menu-list" });
      for (const item of items) {
        const button = element("button", { type: "button", className: "menu-item" });
        button.innerHTML = `<i class="bi bi-${escapeHtml(item.icon)}"></i>${escapeHtml(item.label)}`;
        button.addEventListener("click", () => {
          menu.open = false;
          item.onClick();
        });
        list.append(button);
      }
      menu.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !menu.open) return;
        menu.open = false;
        toggle.focus();
      });
      menu.append(toggle, list);
      actions.append(menu);
      return menu;
    },
  };
}

// A click anywhere else closes an open menu.
document.addEventListener("click", (e) => {
  for (const menu of document.querySelectorAll("details.menu[open]")) {
    if (!menu.contains(e.target)) menu.open = false;
  }
});

/* ------------------------------------------------------------------ */
/* Breadcrumbs: Home / sidebar group / page, read from the sidebar     */
/* ------------------------------------------------------------------ */

function createBreadcrumbs(view, title, parent) {
  const list = element("ol", { className: "flex flex-wrap items-center gap-2 text-sm text-slate-500" });
  const add = (node) => {
    const item = element("li", { className: "flex items-center gap-2" });
    if (list.childElementCount) {
      const divider = element("i", { className: "bi bi-chevron-right text-xs text-slate-400" });
      divider.setAttribute("aria-hidden", "true");
      item.append(divider);
    }
    item.append(node);
    list.append(item);
    return item;
  };

  // The dashboard is home; the link goes away for someone who may not open it.
  const home = element("button", { type: "button", className: "hover:text-blue-600 hover:underline", text: "Home" });
  home.addEventListener("click", () => showView("dashboard")); // showView() comes from app.js
  add(home).dataset.needs = "dashboard:view";

  // The group is the heading above this page's button in the sidebar.
  let node = document.querySelector(`#sidebar [data-view="${view}"]`)?.previousElementSibling;
  while (node && !node.classList.contains("nav-label")) node = node.previousElementSibling;
  if (node) add(element("span", { text: node.textContent.trim() }));

  // A page opened from a list links back to it.
  if (parent) {
    const link = element("button", { type: "button", className: "hover:text-blue-600 hover:underline", text: parent.label });
    link.addEventListener("click", parent.onClick);
    add(link);
  }

  const current = element("span", { className: "font-medium text-slate-700", text: title });
  current.setAttribute("aria-current", "page");
  add(current);

  const nav = element("nav", { className: "mb-8 pt-8" });
  nav.setAttribute("aria-label", "Breadcrumb");
  nav.append(list);
  return nav;
}

/* ------------------------------------------------------------------ */
/* Nav tabs: switch between pages that belong together                 */
/* ------------------------------------------------------------------ */

// tabs: [{ view, label, icon }], each a page in the sidebar; `current` is the one being drawn.
function createNavTabs(tabs, current) {
  const nav = element("nav", { className: "mb-4 flex flex-wrap gap-1 border-b border-slate-200" });
  nav.setAttribute("aria-label", "Sections");
  for (const { view, label, icon } of tabs) {
    const active = view === current;
    const tab = element("button", {
      type: "button",
      className: `-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${
        active ? "border-blue-600 text-blue-600" : "border-transparent text-slate-500 hover:text-slate-800"
      }`,
    });
    tab.innerHTML = `<i class="bi bi-${escapeHtml(icon)}"></i>${escapeHtml(label)}`;
    tab.dataset.needs = `${view}:view`; // hidden from someone who may not open that page
    if (active) tab.setAttribute("aria-current", "page");
    else tab.addEventListener("click", () => showView(view));
    nav.append(tab);
  }
  return nav;
}

/* ------------------------------------------------------------------ */
/* Page layout: breadcrumbs, the page header, then a card of content   */
/* ------------------------------------------------------------------ */

/*
 * createPage(host, { title, description, tabs, parent })
 *   tabs: optional, see createNavTabs(). parent: optional { label, onClick }, the list this came from.
 * Fills `host` (in a "view-..." section) with a page: breadcrumbs, the title, subheader and
 * buttons, then the card.
 * Returns { header, body, panel }: add buttons with header.addButton(), put the content in
 * `body` (the card, also `panel`), and anything else that belongs above the card before `panel`.
 */
export function createPage(host, { title, description, tabs, parent }) {
  const page = element("div", { className: "page page-layout" });
  const top = element("div");
  const panel = element("section", { className: "panel" });
  const body = element("div");
  panel.append(body);
  const view = host.closest('[id^="view-"]')?.id.slice("view-".length);
  page.append(createBreadcrumbs(view, title, parent), top);
  if (tabs) page.append(createNavTabs(tabs, view));
  page.append(panel);
  host.replaceChildren(page);
  return { header: createPageHeader(top, { title, description }), body, panel };
}
