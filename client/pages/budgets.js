import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, escapeHtml, money } from "../core/dom.js";
import { safeIcon } from "../core/icons.js";
import { onShow, onSignOut } from "../core/views.js";
import { bankFields, cardNameField, confirmCardDelete, iconField, withBankId } from "./cards.js";
import { amountField, balanceField, cents, searchControl } from "./shared.js";

/* The Budgets page. */

/* ---------------------------- budgets ----------------------------- */

const allocatedTo = (budget) => cents(budget.cards.reduce((sum, c) => sum + Number(c.amount), 0));

function budgetSplitHtml(budget) {
  const total = Number(budget.current_amount);
  const allocated = allocatedTo(budget);
  const pct = total > 0 ? Math.min(100, (allocated / total) * 100) : 0;
  return `
    <div class="min-w-40">
      <div class="mb-1 h-2 overflow-hidden rounded-full bg-slate-100">
        <div class="h-full rounded-full bg-blue-500" style="width: ${pct}%"></div>
      </div>
      <p class="text-xs text-slate-500">${money(allocated)} split &middot; ${money(cents(total - allocated))} left</p>
    </div>`;
}

function budgetCardChips(budget) {
  if (!budget.cards.length) return `<span class="text-slate-400">No cards</span>`;
  return `<ul class="flex max-w-md flex-wrap gap-2">${budget.cards
    .map(
      (c) => `
      <li class="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pl-2 pr-1 text-xs">
        <i class="bi bi-${safeIcon(c.icon)} text-blue-600"></i>
        <span class="font-medium">${escapeHtml(c.name)}</span>
        <span class="text-slate-500">${money(c.amount)}</span>
        <button type="button" class="rounded px-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
          data-needs="budgets:edit" data-action="remove-card" data-id="${budget.id}" data-card="${c.id}" aria-label="Delete card ${escapeHtml(c.name)}" title="Delete card">
          <i class="bi bi-x-lg"></i>
        </button>
      </li>`
    )
    .join("")}</ul>`;
}

// "Split into a card" from a budget's row: the card form, with the budget already chosen.
async function openSplitForm(budget, page) {
  page.closeForm();
  page.showError("");
  const banks = await bankFields();
  const left = cents(Number(budget.current_amount) - allocatedTo(budget));
  page.showForm({
    title: `Split "${budget.name}" into a card`,
    submitLabel: "Add card",
    submitIcon: "plus-lg",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [iconField(), ...banks, cardNameField(), amountField(), balanceField()],
    onChange: (_values, form) => form.setHint("amount", `${money(left)} left to split.`),
    onSubmit: async (values) => {
      await Services.cards.create({ ...withBankId(values), budget_id: budget.id });
      page.closeForm();
      page.load();
    },
  });
}

// What this month has used of each category's limit.
function budgetLimitsHtml(budget) {
  if (!budget.limits.length) return "";
  return `<p class="mt-3 text-xs font-semibold text-slate-500">Monthly limits</p>
    <ul class="mt-1 grid max-w-md gap-2">${budget.limits
      .map((l) => {
        const pct = Math.min(100, (Number(l.spent) / Number(l.amount)) * 100);
        const full = Number(l.remaining) <= 0;
        return `
        <li class="text-xs">
          <div class="flex items-center justify-between gap-2">
            <span class="font-medium">${escapeHtml(l.category)}</span>
            <span class="ml-auto ${full ? "text-red-600" : "text-slate-500"}">${money(l.spent)} of ${money(l.amount)}</span>
            <button type="button" class="rounded px-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
              data-needs="budgets:edit" data-action="remove-limit" data-id="${budget.id}" data-category="${l.category_id}" aria-label="Remove the ${escapeHtml(l.category)} limit" title="Remove limit">
              <i class="bi bi-x-lg"></i>
            </button>
          </div>
          <div class="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full ${full ? "bg-red-500" : "bg-emerald-500"}" style="width: ${pct}%"></div>
          </div>
        </li>`;
      })
      .join("")}</ul>`;
}

// "Set a category limit" from a budget's row. Saving a category that has one replaces it.
async function openLimitForm(budget, page) {
  page.closeForm();
  page.showError("");
  const categories = await Services.categories.options();
  page.showForm({
    title: `Limit a category in "${budget.name}"`,
    submitLabel: "Save limit",
    submitIcon: "check-lg",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [
      {
        name: "category_id",
        label: "Category",
        type: "select",
        options: categories.map((c) => ({ value: String(c.id), label: c.name })),
      },
      { ...amountField(), label: "Most to spend in a month" },
    ],
    onChange: (values, form) => {
      const current = budget.limits.find((l) => String(l.category_id) === values.category_id);
      form.setHint(
        "amount",
        current
          ? `Now ${money(current.amount)} a month; saving replaces it.`
          : "An expense taking this category past it in a month is refused."
      );
    },
    onSubmit: async ({ category_id, amount }) => {
      await Services.budgets.setLimit(budget.id, category_id, { amount });
      page.closeForm();
      page.load();
    },
  });
}

const budgetsPage = createCrudPage($("view-budgets"), {
  title: "Budgets",
  description: "The money you have, its cards and its category limits.",
  addLabel: "New budget",
  permission: "budgets",
  service: Services.budgets,
  showNew: "last",
  table: {
    columns: [
      { label: "Budget", sortKey: "name", render: (b) => `<span class="font-medium">${escapeHtml(b.name)}</span>` },
      {
        label: "Amount",
        sortKey: "amount",
        render: (b) => `<span class="whitespace-nowrap font-semibold text-blue-600">${money(b.current_amount)}</span>`,
      },
      // One column, so the row actions stay on screen.
      {
        label: "Cards and limits",
        render: (b) => `${budgetSplitHtml(b)}<div class="mt-2">${budgetCardChips(b)}</div>${budgetLimitsHtml(b)}`,
      },
    ],
    controls: [searchControl("Search budgets")],
    pageSize: 5,
    emptyText: "No budgets yet. Add one, then split it into cards.",
  },
  actions: [
    { name: "add-card", label: "Split into a card", icon: "plus-square", needs: "budgets:edit", onClick: openSplitForm },
    { name: "set-limit", label: "Set a category limit", icon: "speedometer2", needs: "budgets:edit", onClick: openLimitForm },
    {
      name: "remove-limit",
      hidden: true, // its buttons are the × beside each limit
      onClick: async (_budget, page, button) => {
        if (!confirm("Remove this limit?")) return;
        await Services.budgets.removeLimit(button.dataset.id, button.dataset.category);
        page.load();
      },
    },
    {
      name: "remove-card",
      hidden: true, // its buttons are the × on each card chip
      onClick: async (_budget, page, button) => {
        if (!confirm(confirmCardDelete())) return;
        await Services.cards.remove(button.dataset.card);
        page.load();
      },
    },
  ],
  form: (budget) => ({
    title: budget ? "Edit budget" : "New budget",
    submitLabel: budget ? "Save changes" : "Add budget",
    submitIcon: budget ? "check-lg" : "plus-lg",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [
      {
        name: "name",
        label: "Name",
        maxLength: 100,
        placeholder: "e.g. Groceries",
        required: true,
        requiredMessage: "Enter a budget name.",
        value: budget?.name,
      },
      {
        name: "current_amount",
        label: "Amount you have",
        type: "number",
        min: 0,
        step: "0.01",
        placeholder: "0.00",
        minMessage: "Amount can't be negative.",
        required: Boolean(budget), // clearing it while editing must not silently mean 0
        value: budget?.current_amount,
      },
    ],
    toPayload: (values) => ({ ...values, current_amount: values.current_amount || "0" }),
  }),
  confirmDelete: (b) => `Delete the budget "${b.name}" and all of its cards?`,
});

const loadBudgets = () => budgetsPage.load();

onShow("budgets", loadBudgets);
onSignOut(() => budgetsPage.reset());
