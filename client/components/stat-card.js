import { element, escapeHtml } from "../core/dom.js";

/* ------------------------------------------------------------------ */
/* Stat card: a label and a big value, with an icon tile beside them   */
/* ------------------------------------------------------------------ */

const STAT_TONES = {
  blue: { tile: "bg-blue-50 text-blue-600", value: "" },
  green: { tile: "bg-emerald-50 text-emerald-600", value: "text-emerald-600" },
  red: { tile: "bg-red-50 text-red-600", value: "text-red-600" },
};

/*
 * createStatCard(parent, { label, icon, tone })   // tone: blue | green | red
 * Adds the card to `parent` and returns { element, set(text, { alert }) }.
 * `icon` is a Bootstrap Icons name without "bi-". `alert: true` shows the value in red.
 */
export function createStatCard(parent, { label, icon, tone = "blue" }) {
  const colors = STAT_TONES[tone];
  const card = element("div", { className: "panel flex items-center gap-4" });
  // Icon tile on the left, label and value stacked beside it.
  const text = element("div", { className: "min-w-0" });
  const tile = element("span", {
    className: `flex size-10 shrink-0 items-center justify-center rounded-xl ${colors.tile}`,
  });
  tile.innerHTML = `<i class="bi bi-${escapeHtml(icon)} text-xl"></i>`;
  const value = element("h3", { className: `truncate text-2xl font-semibold ${colors.value}` });
  text.append(element("p", { className: "text-sm text-slate-500", text: label }), value);
  card.append(tile, text);
  parent.append(card);

  return {
    element: card,
    set(display, { alert = false } = {}) {
      value.textContent = display;
      value.classList.toggle("text-red-600", alert || tone === "red");
    },
  };
}
