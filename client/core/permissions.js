import { $ } from "./dom.js";

// What the signed-in user may see and do.

export const PAGE_ACTIONS = ["view", "create", "edit", "delete"];
export const NO_ACCESS = { is_admin: false, role: null, permissions: {} };
let access = NO_ACCESS; // what the signed-in user may do; the server enforces it

export const can = (page, action = "view") => Boolean(access.permissions[page]?.includes(action));

// Anything marked data-needs="page:action" is hidden without that permission, including buttons
// drawn after this runs.
const permissionStyle = document.head.appendChild(document.createElement("style"));
export const navButtons = () => [...document.querySelectorAll("[data-view]")];
export const firstAllowedView = () => navButtons().map((b) => b.dataset.view).find((v) => can(v)) || "profile";

export function applyAccess(next) {
  access = next;
  const denied = navButtons().flatMap(({ dataset }) =>
    PAGE_ACTIONS.filter((a) => !can(dataset.view, a)).map((a) => `[data-needs="${dataset.view}:${a}"]`)
  );
  permissionStyle.textContent = denied.length ? `${denied.join(",")}{display:none!important}` : "";

  // A page with data-under is a tab of that page, so it has no entry of its own while that one shows.
  navButtons().forEach((button) => {
    const { view, under } = button.dataset;
    button.classList.toggle("hidden", !can(view) || Boolean(under && can(under)));
  });
  $("admin-nav").classList.toggle("hidden", !access.is_admin);
  // A heading with nothing left under it goes too.
  for (const label of document.querySelectorAll("#sidebar nav > .nav-label")) {
    let node = label.nextElementSibling;
    let any = false;
    while (node?.matches("[data-view]")) {
      any ||= !node.classList.contains("hidden");
      node = node.nextElementSibling;
    }
    label.classList.toggle("hidden", !any);
  }
}
