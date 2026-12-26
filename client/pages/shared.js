/* Constants, formatting and form fields used by several pages. */

/* ---------------------------- shared ------------------------------ */

const CATEGORIES = ["Food", "Transport", "Bills", "Shopping", "Entertainment", "Salary", "Other"];
const TYPE_OPTIONS = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
];
const TYPE_FILTER = {
  name: "type",
  type: "select",
  label: "Type",
  options: [{ value: "", label: "All types" }, ...TYPE_OPTIONS],
};
const searchControl = (label) => ({ name: "search", type: "search", label });

// "2026-07-01" -> a local Date (avoids new Date("2026-07-01") parsing it as UTC midnight)
function isoToDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
const formatDay = (iso) =>
  isoToDate(iso).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });

function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const cents = (n) => Math.round(n * 100) / 100;

// The API's timestamps are UTC, but SQLite returns them without saying so.
const utcDate = (iso) => new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);

const BADGE_COLORS = {
  blue: "bg-blue-50 text-blue-600",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700",
  gray: "bg-slate-100 text-slate-600",
};
const badge = (text, color = "blue") =>
  `<span class="whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${BADGE_COLORS[color]}">${escapeHtml(text)}</span>`;

function signedAmount(row) {
  const income = row.type === "income";
  return `<span class="whitespace-nowrap font-medium ${income ? "text-emerald-600" : "text-red-600"}">${income ? "+" : "-"}${money(row.amount)}</span>`;
}

const iconTile = (icon, size = "size-9") =>
  `<span class="flex ${size} shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><i class="bi bi-${icon}"></i></span>`;

// Form fields used by more than one page.
const amountField = (value, extra = {}) => ({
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

// A card's balance: zero or more.
const balanceField = (value = "0.00") => ({
  name: "balance",
  label: "Balance",
  type: "number",
  min: 0,
  step: "0.01",
  placeholder: "0.00",
  required: true,
  requiredMessage: "Enter a balance of 0 or more.",
  minMessage: "Enter a balance of 0 or more.",
  value,
});

const descriptionField = (value, placeholder) => ({
  name: "description",
  label: "Description",
  maxLength: 200,
  placeholder,
  required: true,
  requiredMessage: "Please enter a description.",
  value,
  span: "sm:col-span-2",
});

const typeField = (value = "expense") => ({
  name: "type",
  label: "Type",
  type: "select",
  options: TYPE_OPTIONS,
  value,
});

const categoryField = (value = CATEGORIES[0]) => ({
  name: "category",
  label: "Category",
  type: "select",
  options: [...new Set([...CATEGORIES, value])], // keep a custom category when editing
  value,
});
