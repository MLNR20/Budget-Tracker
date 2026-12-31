import { element } from "../core/dom.js";

/* ------------------------------------------------------------------ */
/* Toasts: short success messages in the top right corner              */
/* ------------------------------------------------------------------ */

const TOAST_MS = 4000;
// In the page from the start: screen readers only announce changes to a region they already know.
const toastHost = element("div", {
  className: "pointer-events-none fixed right-4 top-16 z-50 flex max-w-[calc(100%-2rem)] flex-col items-end gap-2",
});
toastHost.setAttribute("role", "status");
document.body.append(toastHost);

export function showSuccess(message) {
  const toast = element("div", {
    className: "flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 shadow-lg",
  });
  const icon = element("i", { className: "bi bi-check-circle-fill text-emerald-600" });
  icon.setAttribute("aria-hidden", "true");
  toast.append(icon, element("span", { text: message }));
  toastHost.append(toast);
  setTimeout(() => toast.remove(), TOAST_MS);
}

export const clearToasts = () => toastHost.replaceChildren();
