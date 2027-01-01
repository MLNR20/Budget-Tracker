import { Services } from "../api/services.js";
import { $ } from "./dom.js";
import { applyAccess, can, firstAllowedView, navButtons } from "./permissions.js";
import { session } from "./session.js";
import { loadView } from "./views.js";

// The sidebar and the views: every page change goes through showView().

export const SIDEBAR_KEY = "budget-tracker-sidebar-collapsed";
export const VIEW_KEY = "budget-tracker-view";

const sidebar = $("sidebar");

// The top bar's clock: today's date and the time, kept current.
function showNow() {
  const now = new Date();
  $("now").dateTime = now.toISOString();
  $("now").textContent = now.toLocaleString([], {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}
showNow();
setInterval(showNow, 1000);

// A click elsewhere closes the notifications.
document.addEventListener("click", (e) => {
  if (!$("notifications").contains(e.target)) $("notifications").open = false;
});

// Phones: the sidebar is hidden until opened, then floats over the page.
export const isPhone = () => window.matchMedia("(max-width: 767px)").matches;

export function setSidebarCollapsed(collapsed) {
  sidebar.dataset.collapsed = String(collapsed);
  $("sidebar-toggle").setAttribute("aria-expanded", String(!collapsed));
  $("sidebar-open").setAttribute("aria-expanded", String(!collapsed));
  if (!isPhone()) localStorage.setItem(SIDEBAR_KEY, String(collapsed)); // opening it on a phone is not a preference
}

$("sidebar-toggle").addEventListener("click", () => {
  setSidebarCollapsed(sidebar.dataset.collapsed !== "true");
});

// On a phone the opened sidebar closes again after a choice or a tap outside.
$("sidebar-open").addEventListener("click", () => setSidebarCollapsed(false));
$("sidebar-close").addEventListener("click", () => setSidebarCollapsed(true));
$("sidebar-backdrop").addEventListener("click", () => setSidebarCollapsed(true));

const NAV_ACTIVE = ["bg-blue-50", "text-blue-600"];
const NAV_INACTIVE = ["text-slate-600", "hover:bg-slate-100"];

/* ---- the page listener: every page change goes through here ---- */

let currentView = null;
export const activeView = () => currentView;

// Report the page to the server, which records it and answers with the current permissions, so a
// change an administrator made applies here without signing in again.
async function reportView(name) {
  try {
    const next = await Services.pages.visit(name);
    if (!session.user) return; // signed out meanwhile
    applyAccess(next);
    if (!can(currentView)) showView(firstAllowedView());
  } catch {
    // Not worth an error on screen: the server checks permissions on every request anyway.
  }
}

export function showView(name) {
  if (!can(name)) name = firstAllowedView();
  currentView = name;
  localStorage.setItem(VIEW_KEY, name);
  // The entry to highlight: a tab lights up the page it sits under, if that one is listed.
  const under = navButtons().find((btn) => btn.dataset.view === name)?.dataset.under;
  const entry = under && can(under) ? under : name;
  navButtons().forEach((btn) => {
    const active = btn.dataset.view === entry;
    btn.classList.add(...(active ? NAV_ACTIVE : NAV_INACTIVE));
    btn.classList.remove(...(active ? NAV_INACTIVE : NAV_ACTIVE));
    $("view-" + btn.dataset.view).classList.toggle("hidden", btn.dataset.view !== name);
  });
  reportView(name);
  loadView(name);
}

// The app's name and icon lead home (or to the first page this user may open).
$("brand-home").addEventListener("click", () => {
  showView("dashboard");
  if (isPhone()) setSidebarCollapsed(true);
});

document.querySelectorAll("[data-view]").forEach((btn) =>
  btn.addEventListener("click", () => {
    showView(btn.dataset.view);
    if (isPhone()) setSidebarCollapsed(true);
  })
);
