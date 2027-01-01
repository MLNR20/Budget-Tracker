import { Services } from "../api/services.js";
import { escapeHtml, money, saveFile } from "../core/dom.js";

/* Constants, formatting and form fields used by several pages. */

/* ---------------------------- shared ------------------------------ */

const TYPE_OPTIONS = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
];
export const TYPE_FILTER = {
  name: "type",
  type: "select",
  label: "Type",
  options: [{ value: "", label: "All types" }, ...TYPE_OPTIONS],
};
export const searchControl = (label) => ({ name: "search", type: "search", label });

// "2026-07-01" -> a local Date (avoids new Date("2026-07-01") parsing it as UTC midnight)
function isoToDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export const formatDay = (iso) =>
  isoToDate(iso).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });

// A date as "YYYY-MM-DD" in the user's own time zone, as date inputs want it.
export function toIsoDay(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const todayIso = () => toIsoDay(new Date());

export const cents = (n) => Math.round(n * 100) / 100;

// The API's timestamps are UTC, but SQLite returns them without saying so.
export const utcDate = (iso) => new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);

const BADGE_COLORS = {
  blue: "bg-blue-50 text-blue-600",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700",
  gray: "bg-slate-100 text-slate-600",
};
export const badge = (text, color = "blue") =>
  `<span class="whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${BADGE_COLORS[color]}">${escapeHtml(text)}</span>`;

export function signedAmount(row) {
  const income = row.type === "income";
  return `<span class="whitespace-nowrap font-medium ${income ? "text-emerald-600" : "text-red-600"}">${income ? "+" : "-"}${money(row.amount)}</span>`;
}

export const iconTile = (icon, size = "size-9") =>
  `<span class="flex ${size} shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><i class="bi bi-${icon}"></i></span>`;

// Form fields used by more than one page.
export const amountField = (value, extra = {}) => ({
  name: "amount",
  label: "Amount",
  type: "number",
  min: 0.01,
  step: "0.01",
  placeholder: "0.00",
  required: true,
  requiredMessage: "Enter an amount greater than 0.",
  minMessage: "Enter an amount greater than 0.",
  value,
  ...extra,
});

// Money left somewhere: red once it is below zero.
export const moneyHtml = (value) =>
  `<span class="whitespace-nowrap ${Number(value) < 0 ? "text-red-600" : ""}">${money(value)}</span>`;

// What a card or bank had before any transactions were linked to it: zero or more.
export const balanceField = (value = "0.00") => ({
  name: "balance",
  label: "Starting balance",
  type: "number",
  min: 0,
  step: "0.01",
  placeholder: "0.00",
  required: true,
  requiredMessage: "Enter a balance of 0 or more.",
  minMessage: "Enter a balance of 0 or more.",
  value,
});

export const descriptionField = (value, placeholder) => ({
  name: "description",
  label: "Description",
  maxLength: 200,
  placeholder,
  required: true,
  requiredMessage: "Please enter a description.",
  value,
  span: "sm:col-span-2",
});

export const typeField = (value = "expense") => ({
  name: "type",
  label: "Type",
  type: "select",
  options: TYPE_OPTIONS,
  value,
});

// The user's own categories. A row keeps its category after that one is deleted, so `current`
// stays selectable; a new row starts on `preferred` if the user still has it.
export async function categoryField(current, preferred) {
  const names = (await Services.categories.options()).map((c) => c.name);
  const value = current ?? (names.includes(preferred) ? preferred : names[0]);
  return { name: "category", label: "Category", type: "select", options: [...new Set([...names, value])], value };
}

// Cards and Banks share a tab bar under their headers.
export const MONEY_TABS = [
  { view: "cards", label: "Cards", icon: "credit-card" },
  { view: "banks", label: "Banks", icon: "bank" },
];

export const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

// Downloads the whole list (not just the page on screen) with the table's search and sort.
async function downloadList(list, format, { search, sort_by, sort_dir, date_from }) {
  const file = await Services.reports.list(list, format, {
    search,
    sort_by,
    sort_dir,
    date_from,
    tz_offset_minutes: -new Date().getTimezoneOffset(),
  });
  saveFile(file, `${list}-${todayIso()}.${format}`);
}

// One "Export" dropdown holding both file types; `list` is "accounts", "roles" or "expenses".
export const exportActions = (list) => [
  {
    label: "Export",
    icon: "download",
    items: [
      { format: "pdf", label: "Print PDF", icon: "printer" },
      { format: "csv", label: "Export CSV", icon: "filetype-csv" },
    ].map(({ format, label, icon }) => ({
      label,
      icon,
      onClick: (page) => downloadList(list, format, page.table.lastQuery()),
    })),
  },
];
