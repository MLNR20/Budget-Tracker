import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, escapeHtml, money } from "../core/dom.js";
import { onShow, onSignOut } from "../core/views.js";
import { amountField, badge, descriptionField, searchControl, todayIso } from "./shared.js";

/* The Debts page: what your debtors have borrowed. */

const STATUSES = { unpaid: "Unpaid", partially_paid: "Partially paid", paid: "Paid" };
const STATUS_COLORS = { unpaid: "gray", partially_paid: "blue", paid: "green" };

const statusOptions = Object.entries(STATUSES).map(([value, label]) => ({ value, label }));

// A calendar date with no time of day, shown as that same day everywhere.
const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString();

async function debtForm(debt) {
  const debtors = await Services.debtors.options();
  if (!debtors.length) throw new Error("Add a debtor first, then record what they borrowed.");
  return {
    title: debt ? "Edit debt" : "New debt",
    submitLabel: debt ? "Save changes" : "Add debt",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [
      {
        name: "debtor_id",
        label: "Debtor",
        type: "select",
        options: debtors.map((d) => ({ value: d.id, label: `${d.first_name} ${d.last_name}` })),
        value: debt?.debtor_id,
        span: "sm:col-span-2",
      },
      amountField(debt?.amount),
      {
        name: "borrowed_date",
        label: "Date borrowed",
        type: "date",
        max: todayIso(),
        required: true,
        requiredMessage: "Pick the date it was borrowed.",
        value: debt?.borrowed_date ?? todayIso(),
      },
      { name: "status", label: "Status", type: "select", options: statusOptions, value: debt?.status ?? "unpaid", span: "sm:col-span-2" },
      { ...descriptionField(debt?.description, "e.g. Lent for tuition"), span: "sm:col-span-2" },
    ],
  };
}

const debtsPage = createCrudPage($("view-debts"), {
  title: "Debts",
  description: "What your debtors have borrowed.",
  addLabel: "New debt",
  permission: "debts",
  service: Services.debts,
  showNew: "first",
  table: {
    columns: [
      { label: "Debtor", sortKey: "debtor", render: (d) => `<span class="font-medium">${escapeHtml(d.debtor_name)}</span>` },
      { label: "Date borrowed", sortKey: "date", render: (d) => `<span class="whitespace-nowrap text-slate-500">${day(d.borrowed_date)}</span>` },
      { label: "Description", sortKey: "description", render: (d) => escapeHtml(d.description) },
      { label: "Status", sortKey: "status", render: (d) => badge(STATUSES[d.status], STATUS_COLORS[d.status]) },
      { label: "Amount", sortKey: "amount", align: "right", render: (d) => `<span class="whitespace-nowrap font-medium">${money(d.amount)}</span>` },
    ],
    controls: [
      searchControl("Search debts"),
      { name: "status", type: "select", label: "Status", options: [{ value: "", label: "All statuses" }, ...statusOptions] },
    ],
    emptyText: "No debts yet. Click New debt to record what someone borrowed.",
  },
  form: debtForm,
  confirmDelete: (d) => `Delete the debt "${d.description}" of ${d.debtor_name}?`,
});

onShow("debts", () => debtsPage.load());
onSignOut(() => debtsPage.reset());
