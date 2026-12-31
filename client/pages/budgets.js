import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { pageOfArray, sortedRows } from "../components/paged-list.js";
import { $, escapeHtml, money } from "../core/dom.js";
import { safeIcon } from "../core/icons.js";
import { onShow, onSignOut } from "../core/views.js";
import { bankFields, cardNameField, confirmCardDelete, iconField, withBankId } from "./cards.js";
import { amountField, balanceField, cents, moneyHtml, searchControl } from "./shared.js";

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
      <p class="text-xs text-slate-500">${money(allocated)} split &middot; ${money(cents(total - allocated))} not split</p>
    </div>`;
}

function budgetCardChips(budget) {
  if (!budget.cards.length) return "";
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

const budgetsPage = createCrudPage($("budgets-list-view"), {
  title: "Budgets",
  description: "The money you have, and how it is split into cards.",
  addLabel: "New budget",
  permission: "budgets",
  service: Services.budgets,
  showNew: "last",
  table: {
    columns: [
      {
        label: "Budget",
        sortKey: "name",
        render: (b) => `<button type="button" data-action="open" data-id="${b.id}" class="text-left font-medium text-blue-600 hover:underline">${escapeHtml(b.name)}</button>`,
      },
      {
        label: "Amount",
        sortKey: "amount",
        render: (b) => `<span class="whitespace-nowrap font-semibold text-blue-600">${money(b.current_amount)}</span>`,
      },
      { label: "Spent", sortKey: "spent", render: (b) => moneyHtml(b.spent) },
      { label: "Left", sortKey: "left", render: (b) => `<span class="font-semibold">${moneyHtml(b.left)}</span>` },
      // One column, so the row actions stay on screen.
      { label: "Cards", render: (b) => `${budgetSplitHtml(b)}<div class="mt-2">${budgetCardChips(b)}</div>` },
    ],
    controls: [searchControl("Search budgets")],
    pageSize: 5,
    emptyText: "No budgets yet. Add one, then split it into cards.",
  },
  actions: [
    { name: "add-card", label: "Split into a card", icon: "plus-square", needs: "budgets:edit", onClick: openSplitForm },
    { name: "open", label: "View details", icon: "eye", onClick: (budget) => openBudget(budget) },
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

/* ------------------------ budget details -------------------------- */
/* One budget's monthly limits, category by category.                 */

let detailPage = null;

// What this month has used of a limit, as a bar.
function limitHtml(limit) {
  const pct = Math.min(100, (Number(limit.spent) / Number(limit.amount)) * 100);
  const full = Number(limit.remaining) <= 0;
  const used = `${money(limit.spent)} spent, ${money(limit.remaining)} left this month`;
  return `
    <div class="min-w-48" title="${used}">
      <span class="font-semibold">${money(limit.amount)}</span>
      <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="${used}">
        <div class="h-full rounded-full ${full ? "bg-red-500" : "bg-emerald-500"}" style="width: ${pct}%"></div>
      </div>
    </div>`;
}

// The page component's view of a budget's limits: a row's id is its category's.
function limitService(budgetId) {
  const rows = async () =>
    (await Services.budgets.limits(budgetId)).map((l) => ({ ...l, id: l.category_id }));
  return {
    // There are only as many as the user has categories, so searching and paging happen here.
    page: async ({ search, sort_by, sort_dir, ...query }) => {
      const term = (search || "").toLowerCase();
      const found = (await rows()).filter((l) => l.category.toLowerCase().includes(term));
      return pageOfArray(sortedRows(found, sort_by || "category", sort_dir), query);
    },
    create: ({ category_id, amount }) => Services.budgets.setLimit(budgetId, category_id, { amount }),
    update: (categoryId, { amount }) => Services.budgets.setLimit(budgetId, categoryId, { amount }),
    remove: (categoryId) => Services.budgets.removeLimit(budgetId, categoryId),
  };
}

// The categories to choose from: the row's own when editing, else those still without a limit.
async function limitCategories(budgetId, row) {
  if (row) return [{ value: String(row.category_id), label: row.category }];
  const [categories, limits] = await Promise.all([
    Services.categories.options(),
    Services.budgets.limits(budgetId),
  ]);
  const taken = new Set(limits.map((l) => l.category_id));
  const free = categories.filter((c) => !taken.has(c.id));
  if (!free.length) throw new Error("Every category already has a limit.");
  return free.map((c) => ({ value: String(c.id), label: c.name }));
}

function openBudget(budget) {
  const month = new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" });
  detailPage?.reset();
  detailPage = createCrudPage($("budget-detail"), {
    title: budget.name,
    description: `${money(budget.left)} left of ${money(budget.current_amount)}. Each bar shows what ${month} has used.`,
    parent: { label: "Budgets", onClick: showBudgetList },
    addLabel: "Add limit",
    needs: "budgets:edit",
    service: limitService(budget.id),
    table: {
      columns: [
        { label: "Category", sortKey: "category", render: (l) => `<span class="font-medium">${escapeHtml(l.category)}</span>` },
        { label: "Limit", sortKey: "amount", render: limitHtml },
      ],
      controls: [searchControl("Search limits")],
      startDate: false,
      globalSearch: false,
      emptyText: "No limits yet. Click Add limit to cap a category's spending each month.",
    },
    form: async (row) => ({
      title: row ? "Edit limit" : "Add limit",
      submitLabel: row ? "Save changes" : "Add limit",
      submitIcon: row ? "check-lg" : "plus-lg",
      fields: [
        {
          name: "category_id",
          label: "Category",
          type: "select",
          options: await limitCategories(budget.id, row),
          disabled: Boolean(row),
        },
        { ...amountField(row?.amount), label: "Most to spend in a month" },
      ],
    }),
    confirmDelete: (l) => `Remove the ${l.category} limit?`,
  });
  $("budgets-list-view").classList.add("hidden");
  $("budget-detail").classList.remove("hidden");
  detailPage.load();
}

function showBudgetList() {
  $("budget-detail").classList.add("hidden");
  $("budgets-list-view").classList.remove("hidden");
  budgetsPage.load();
}

onShow("budgets", showBudgetList); // always land on the list
onSignOut(() => {
  budgetsPage.reset();
  detailPage?.reset();
  detailPage = null;
  $("budget-detail").replaceChildren();
});
