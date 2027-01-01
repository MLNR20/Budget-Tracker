import { api } from "../api/http.js";
import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, escapeHtml } from "../core/dom.js";
import { onBeforeEnter, onShow, onSignOut } from "../core/views.js";
import { refreshTransactions } from "./dashboard.js";
import {
  TYPE_FILTER,
  amountField,
  badge,
  categoryField,
  descriptionField,
  formatDay,
  searchControl,
  signedAmount,
  todayIso,
  typeField,
} from "./shared.js";

/* The Recurring page. */

/* --------------------------- recurring ---------------------------- */

// Ask the server to create everything that has come due. It's idempotent, so calling it again
// just returns 0. Throttled so login + opening the dashboard don't fire it twice in a row.
let lastCatchUp = 0;

export async function catchUpRecurring() {
  if (Date.now() - lastCatchUp < 5000) return 0;
  lastCatchUp = Date.now();
  try {
    const result = await api("/recurring/process", { method: "POST" });
    return result.created;
  } catch {
    return 0; // never block the app on this; the next visit retries
  }
}

const FREQUENCY_OPTIONS = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];
const frequencyLabel = (value) => FREQUENCY_OPTIONS.find((o) => o.value === value)?.label || value;
const hasEnded = (rule) => Boolean(rule.end_date && rule.next_run_date > rule.end_date);

function ruleStatus(rule) {
  if (hasEnded(rule)) return badge("Ended", "gray");
  if (!rule.is_active) return badge("Paused", "amber");
  return `<span class="whitespace-nowrap text-slate-500">${formatDay(rule.next_run_date)}</span>`;
}

const recurringPage = createCrudPage($("view-recurring"), {
  title: "Recurring",
  description: "Bills and income that are added automatically.",
  addLabel: "New recurring",
  permission: "recurring",
  service: Services.recurring,
  table: {
    columns: [
      {
        label: "Description",
        sortKey: "description",
        render: (r) => `<p class="font-medium">${escapeHtml(r.description)}</p><p class="text-xs text-slate-500">${escapeHtml(r.category)}</p>`,
      },
      {
        label: "Repeats",
        sortKey: "frequency",
        render: (r) => `<p>${frequencyLabel(r.frequency)}</p>${r.end_date ? `<p class="whitespace-nowrap text-xs text-slate-500">until ${formatDay(r.end_date)}</p>` : ""}`,
      },
      { label: "Next", sortKey: "next_run_date", render: ruleStatus },
      { label: "Amount", sortKey: "amount", align: "right", render: signedAmount },
    ],
    controls: [
      searchControl("Search description or category"),
      TYPE_FILTER,
      {
        name: "is_active",
        type: "select",
        label: "Status",
        options: [
          { value: "", label: "Any status" },
          { value: "true", label: "Active" },
          { value: "false", label: "Paused or ended" },
        ],
      },
    ],
    emptyText: "No recurring transactions yet.",
  },
  actions: [
    {
      name: "toggle",
      label: (r) => (r.is_active ? "Pause" : "Resume"),
      icon: (r) => (r.is_active ? "pause-fill" : "play-fill"),
      needs: "recurring:edit",
      visible: (r) => !hasEnded(r),
      onClick: async (rule, page) => {
        const resume = !rule.is_active;
        await Services.recurring.update(rule.id, { is_active: resume });
        page.showInfo(resume ? "Resumed. Anything missed while it was paused is skipped." : "");
        page.load();
      },
    },
  ],
  form: async (rule) => {
    const category = await categoryField(rule?.category, "Bills");
    let type = rule?.type ?? "expense";
    return {
      title: rule ? "Edit recurring" : "New recurring",
      submitLabel: rule ? "Save changes" : "Add recurring",
      submitIcon: rule ? "check-lg" : "plus-lg",
      fields: [
        descriptionField(rule?.description, "e.g. Rent"),
        amountField(rule?.amount),
        typeField(rule?.type),
        category,
        // Frequency and start date are fixed once created.
        {
          name: "frequency",
          label: "Repeats",
          type: "select",
          options: FREQUENCY_OPTIONS,
          value: rule?.frequency || "monthly",
          disabled: Boolean(rule),
        },
        {
          name: "start_date",
          label: "Starts",
          type: "date",
          required: true,
          requiredMessage: "Pick a start date.",
          value: rule?.start_date || todayIso(),
          disabled: Boolean(rule),
        },
        {
          name: "end_date",
          label: "Ends",
          type: "date",
          optional: true,
          nullable: true,
          value: rule?.end_date,
          validate: (end, values) =>
            end && end < values.start_date ? "The end date can't be before the start date." : "",
        },
      ],
      toPayload: ({ frequency, start_date, ...values }) =>
        rule ? values : { ...values, frequency, start_date },
      // A new income entry is usually pay, so it starts on Salary.
      onChange: (values, form) => {
        if (rule || values.type === type) return;
        type = values.type;
        const wanted = type === "income" ? "Salary" : category.value;
        if (category.options.includes(wanted)) form.set({ category: wanted });
      },
    };
  },
  onSaved: (saved, rule, page) => {
    const n = saved.occurrences_generated;
    if (!rule && n > 0) {
      page.showInfo(`Added ${n} transaction${n === 1 ? "" : "s"} so far for "${saved.description}".`);
    }
  },
  confirmDelete: () => "Delete this recurring rule? Transactions it already created are kept.",
  onChanged: () => refreshTransactions(), // backfilled transactions may now exist
});

const loadRecurring = () => recurringPage.load();

onShow("recurring", loadRecurring);
onBeforeEnter(catchUpRecurring);
onSignOut(() => {
  recurringPage.reset();
  lastCatchUp = 0;
});
