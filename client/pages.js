/* ------------------------------------------------------------------ */
/* Pages. Each list page is the CRUD page template from components.js  */
/* plus its columns and form fields. `$`, `money`, `escapeHtml`,       */
/* `safeIcon`, CARD_ICONS and loadCharts() come from app.js.           */
/* ------------------------------------------------------------------ */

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

/* ------------------------- transactions --------------------------- */

const transactionColumns = {
  date: {
    label: "Date",
    sortKey: "date",
    render: (t) => `<span class="whitespace-nowrap text-slate-500">${new Date(t.date_created).toLocaleDateString()}</span>`,
  },
  description: { label: "Description", sortKey: "description", render: (t) => escapeHtml(t.description) },
  category: { label: "Category", sortKey: "category", render: (t) => badge(t.category) },
  type: {
    label: "Type",
    sortKey: "type",
    render: (t) => badge(t.type === "income" ? "Income" : "Expense", t.type === "income" ? "green" : "gray"),
  },
  amount: { label: "Amount", sortKey: "amount", align: "right", render: signedAmount },
};

const categoryFilter = {
  name: "category",
  type: "select",
  label: "Category",
  options: [{ value: "", label: "All categories" }],
};

const confirmTransactionDelete = (t) => `Delete the transaction "${t.description}"?`;

function saveFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function openExpenseExport(page) {
  page.closeForm();
  page.showError("");
  page.showInfo("");
  page.showForm({
    title: "Export expenses",
    submitLabel: "Download",
    submitIcon: "download",
    fields: [
      {
        name: "format",
        label: "File type",
        type: "select",
        options: [
          { value: "pdf", label: "PDF" },
          { value: "csv", label: "CSV (spreadsheet)" },
        ],
      },
      {
        name: "report",
        label: "Report",
        type: "select",
        options: [
          { value: "detailed", label: "Every expense" },
          { value: "category", label: "Totals by category" },
        ],
      },
      {
        name: "category",
        label: "Category",
        type: "select",
        options: [{ value: "", label: "All categories" }, ...usedCategories],
      },
      { name: "date_from", label: "From", type: "date", optional: true },
      {
        name: "date_to",
        label: "To",
        type: "date",
        optional: true,
        validate: (to, values) =>
          to && values.date_from && to < values.date_from ? "The end date can't be before the start date." : "",
      },
    ],
    onSubmit: async ({ format, ...values }) => {
      const file = await Services.reports.expenses(format, {
        ...values,
        // Minutes east of UTC, so the dates match what this user sees.
        tz_offset_minutes: -new Date().getTimezoneOffset(),
      });
      saveFile(file, `expenses-${values.report}-${todayIso()}.${format}`);
      page.closeForm();
    },
  });
}

// The Transactions view.
const transactionPage = createCrudPage($("view-transactions"), {
  title: "Transactions",
  description: "Add, edit and delete your income and expenses.",
  addLabel: "New transaction",
  permission: "transactions",
  service: Services.transactions,
  showNew: "first", // newest first
  headerActions: [
    { label: "Export expenses", icon: "download", className: "btn-secondary", onClick: openExpenseExport },
  ],
  table: {
    columns: Object.values(transactionColumns),
    controls: [searchControl("Search transactions"), TYPE_FILTER, categoryFilter],
    pageSizes: [10, 25, 50, 100],
    emptyText: "No transactions yet.",
  },
  form: (row) => ({
    title: row ? "Edit Transaction" : "Add Transaction",
    submitLabel: row ? "Save changes" : "Add",
    submitIcon: row ? "check-lg" : "plus-lg",
    fields: [
      descriptionField(row?.description, "e.g. Groceries"),
      amountField(row?.amount),
      typeField(row?.type),
      categoryField(row?.category),
    ],
  }),
  confirmDelete: confirmTransactionDelete,
  onChanged: () => refreshDashboardNumbers(),
});

/* --------------------------- dashboard ---------------------------- */

let transactionCount = 0;
let usedCategories = []; // for the filter dropdowns
let summaryRequestId = 0;

const statCards = {
  balance: createStatCard($("stat-cards"), { label: "Balance", icon: "wallet2", tone: "blue" }),
  income: createStatCard($("stat-cards"), { label: "Income", icon: "arrow-up-circle", tone: "green" }),
  expenses: createStatCard($("stat-cards"), { label: "Expenses", icon: "arrow-down-circle", tone: "red" }),
};
for (const card of Object.values(statCards)) card.set(money(0));

function showTransactionsError(message) {
  $("transactions-error").textContent = message;
  $("transactions-error").classList.toggle("hidden", !message);
}

const dashboardTable = createDataTable($("dashboard-table"), {
  fetchPage: Services.transactions.page,
  columns: ["description", "category", "date", "amount"].map((key) => transactionColumns[key]),
  controls: [searchControl("Search transactions"), TYPE_FILTER],
  pageSizes: [10, 25, 50],
  emptyText: "No transactions yet.",
  onError: showTransactionsError,
  actions: [
    {
      name: "delete",
      label: "Delete",
      icon: "x-lg",
      needs: "dashboard:delete",
      onClick: async (t) => {
        if (!confirm(confirmTransactionDelete(t))) return;
        try {
          await Services.transactions.remove(t.id);
          refreshTransactions();
        } catch (err) {
          if (err.message !== "Unauthorized") showTransactionsError(err.message);
        }
      },
    },
  ],
});

// A read-only icon tile for one card.
function cardTileHtml(card) {
  const total = Number(card.budget_amount);
  const share = total > 0 ? Math.round((Number(card.amount) / total) * 100) : 0;
  return `
    <li class="rounded-2xl border border-slate-200 bg-white p-4">
      <span class="mb-3 flex size-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
        <i class="bi bi-${safeIcon(card.icon)} text-3xl"></i>
      </span>
      <p class="truncate font-medium">${escapeHtml(card.name)}</p>
      <p class="text-lg font-semibold">${money(card.amount)}</p>
      <p class="truncate text-xs text-slate-500">${escapeHtml(card.budget_name)} &middot; ${share}%</p>
    </li>`;
}

const dashboardCards = createPagedList({
  fetchPage: Services.cards.page,
  pageSizes: [8, 16, 32],
  compact: true,
  pagerHost: $("dashboard-cards-pager"),
  onError: (message) => {
    $("dashboard-cards-error").textContent = message;
    $("dashboard-cards-error").classList.toggle("hidden", !message);
  },
  render: ({ items, total }) => {
    $("dashboard-cards").innerHTML = items.map(cardTileHtml).join("");
    $("dashboard-cards-empty").classList.toggle("hidden", total > 0);
  },
});

// Totals come from the server: they cover every transaction, not just the page on screen.
async function loadSummary() {
  const requestId = ++summaryRequestId;
  try {
    const summary = await Services.transactions.summary();
    if (requestId !== summaryRequestId) return;
    transactionCount = summary.count;
    usedCategories = summary.categories;
    statCards.income.set(money(summary.income));
    statCards.expenses.set(money(summary.expenses));
    statCards.balance.set(money(summary.balance), { alert: Number(summary.balance) < 0 });
    transactionPage.table.setOptions("category", [
      ...categoryFilter.options,
      ...summary.categories,
    ]);
  } catch (err) {
    if (requestId === summaryRequestId && err.message !== "Unauthorized") {
      showTransactionsError(err.message);
    }
  }
}

// Everything on the dashboard that depends on the transactions.
function refreshDashboardNumbers() {
  refreshNumbers();
  if (can("dashboard")) dashboardTable.load();
}

// Transactions changed somewhere other than the Transactions view itself.
function refreshTransactions() {
  refreshDashboardNumbers();
  if (can("transactions")) transactionPage.load();
}

function loadDashboard() {
  dashboardCards.load();
  dashboardTable.load();
}

$("clear-all").addEventListener("click", async () => {
  if (!transactionCount || !confirm(`Delete all ${transactionCount} transactions?`)) return;
  try {
    await Services.transactions.clear();
    transactionPage.closeForm();
    refreshTransactions();
  } catch (err) {
    if (err.message !== "Unauthorized") showTransactionsError(err.message);
  }
});

/* ----------------------------- cards ------------------------------ */

const budgetFilterOptions = (budgets) => [
  { value: "", label: "All budgets" },
  ...budgets.map((b) => ({ value: b.id, label: b.name })),
];

// How much of a budget is still unsplit (ignoring the card being edited).
function leftToSplit(budget, editingCard = null) {
  let allocated = Number(budget.allocated);
  if (editingCard && editingCard.budget_id === budget.id) allocated -= Number(editingCard.amount);
  return cents(Number(budget.current_amount) - allocated);
}

const iconField = (value) => ({
  name: "icon",
  label: "Icon",
  type: "icons",
  options: CARD_ICONS,
  keywords: CARD_ICON_KEYWORDS,
  value: value && safeIcon(value),
});

const cardNameField = (value) => ({
  name: "name",
  label: "Name",
  maxLength: 100,
  placeholder: "e.g. Groceries",
  required: true,
  requiredMessage: "Enter a card name.",
  value,
});

// The bank a card belongs to (optional). Left out when the banks can't be listed, so saving
// doesn't unlink the card's bank.
async function bankFields(card = null) {
  if (!can("banks")) return [];
  const banks = await Services.banks.options();
  return [
    {
      name: "bank_id",
      label: "Bank",
      type: "select",
      optional: true,
      nullable: true,
      options: [{ value: "", label: "No bank" }, ...banks.map((b) => ({ value: b.id, label: b.name }))],
      value: card?.bank_id ?? "",
    },
  ];
}

// What the card API takes: the bank's id as a number, or null for none.
const withBankId = (values) =>
  values.bank_id ? { ...values, bank_id: Number(values.bank_id) } : values;

const confirmCardDelete = () => "Delete this card? Its amount goes back to the budget.";

const cardsPage = createCrudPage($("view-cards"), {
  title: "Cards",
  description: "Split your budgets into cards.",
  addLabel: "New card",
  permission: "cards",
  service: Services.cards,
  showNew: "last",
  table: {
    columns: [
      {
        label: "Card",
        sortKey: "name",
        render: (c) => `<div class="flex items-center gap-3">${iconTile(safeIcon(c.icon))}<span class="font-medium">${escapeHtml(c.name)}</span></div>`,
      },
      { label: "Budget", render: (c) => escapeHtml(c.budget_name) },
      { label: "Bank", render: (c) => (c.bank_name ? escapeHtml(c.bank_name) : '<span class="text-slate-400">&ndash;</span>') },
      {
        label: "Share of budget",
        render: (c) => {
          const total = Number(c.budget_amount);
          return `${total > 0 ? Math.round((Number(c.amount) / total) * 100) : 0}%`;
        },
      },
      {
        label: "Amount",
        sortKey: "amount",
        align: "right",
        render: (c) => `<span class="whitespace-nowrap font-medium">${money(c.amount)}</span>`,
      },
      {
        label: "Balance",
        align: "right",
        render: (c) => `<span class="whitespace-nowrap">${money(c.balance)}</span>`,
      },
    ],
    controls: [
      searchControl("Search cards"),
      { name: "budget_id", type: "select", label: "Budget", options: budgetFilterOptions([]) },
    ],
    pageSizes: [10, 25, 50],
    emptyText: "No cards yet. Click New card to split one of your budgets.",
  },
  form: async (card) => {
    const budgets = await Services.budgets.options();
    if (!budgets.length) throw new Error("Create a budget first, then split it into cards.");
    const banks = await bankFields(card);
    return {
      title: card ? "Edit card" : "New card",
      submitLabel: card ? "Save changes" : "Create card",
      layout: "grid gap-4 sm:grid-cols-3",
      fields: [
        iconField(card?.icon),
        {
          name: "budget_id",
          label: "Budget",
          type: "select",
          options: budgets.map((b) => ({ value: b.id, label: b.name })),
          value: card?.budget_id,
          // The API doesn't move a card between budgets, so the budget is fixed once created.
          disabled: Boolean(card),
        },
        ...banks,
        cardNameField(card?.name),
        amountField(card?.amount),
        balanceField(card?.balance),
      ],
      onChange: (values, form) => {
        const budget = budgets.find((b) => b.id === Number(values.budget_id));
        form.setHint("budget_id", budget ? `${money(leftToSplit(budget, card))} left to split.` : "");
      },
      toPayload: ({ budget_id, ...values }) =>
        card ? withBankId(values) : { ...withBankId(values), budget_id: Number(budget_id) },
    };
  },
  confirmDelete: confirmCardDelete,
});

async function loadCardsView() {
  try {
    const budgets = await Services.budgets.options();
    cardsPage.table.setOptions("budget_id", budgetFilterOptions(budgets));
    const chosen = cardsPage.table.query().budget_id;
    if (chosen && !budgets.some((b) => b.id === Number(chosen))) {
      return cardsPage.table.setQuery({ budget_id: "" }); // that budget was deleted
    }
    cardsPage.load();
  } catch (err) {
    if (err.message !== "Unauthorized") cardsPage.showError(err.message);
  }
}

/* ----------------------------- banks ------------------------------ */

const banksPage = createCrudPage($("view-banks"), {
  title: "Banks",
  description: "The banks you keep your money in.",
  addLabel: "New bank",
  permission: "banks",
  service: Services.banks,
  showNew: "last",
  table: {
    columns: [
      {
        label: "Bank",
        sortKey: "name",
        render: (b) => `<div class="flex items-center gap-3">${iconTile(safeIcon(b.icon))}<span class="font-medium">${escapeHtml(b.name)}</span></div>`,
      },
      {
        label: "Added",
        sortKey: "date",
        render: (b) => escapeHtml(new Date(b.date_created).toLocaleDateString()),
      },
    ],
    controls: [searchControl("Search banks")],
    pageSizes: [10, 25, 50],
    emptyText: "No banks yet. Click New bank to add one.",
  },
  form: (bank) => ({
    title: bank ? "Edit bank" : "New bank",
    submitLabel: bank ? "Save changes" : "Create bank",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [
      { ...iconField(bank?.icon ?? "bank") },
      {
        name: "name",
        label: "Name",
        maxLength: 100,
        placeholder: "e.g. BDO",
        required: true,
        requiredMessage: "Enter a bank name.",
        value: bank?.name,
      },
    ],
  }),
  confirmDelete: (b) => `Delete the bank "${b.name}"?`,
});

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

const budgetsPage = createCrudPage($("view-budgets"), {
  title: "Budgets",
  description: "The money you have, and how it is split into cards.",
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
      { label: "Cards", render: (b) => `${budgetSplitHtml(b)}<div class="mt-2">${budgetCardChips(b)}</div>` },
    ],
    controls: [searchControl("Search budgets")],
    pageSizes: [5, 10, 25],
    emptyText: "No budgets yet. Add one, then split it into cards.",
  },
  actions: [
    { name: "add-card", label: "Split into a card", icon: "plus-square", needs: "budgets:edit", onClick: openSplitForm },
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

/* --------------------------- recurring ---------------------------- */

// Ask the server to create everything that has come due. It's idempotent, so calling it again
// just returns 0. Throttled so login + opening the dashboard don't fire it twice in a row.
let lastCatchUp = 0;

async function catchUpRecurring() {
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
  description:
    "Set up a bill or income once. It's added to your transactions every period, and anything that came due while you were away is added the next time you open the app.",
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
    pageSizes: [10, 25, 50],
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
  form: (rule) => ({
    title: rule ? "Edit recurring" : "New recurring",
    submitLabel: rule ? "Save changes" : "Add recurring",
    submitIcon: rule ? "check-lg" : "plus-lg",
    fields: [
      descriptionField(rule?.description, "e.g. Rent"),
      amountField(rule?.amount),
      typeField(rule?.type),
      categoryField(rule?.category || "Bills"),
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
  }),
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

/* ----------------------------- goals ------------------------------ */
/* The list uses the page template. One goal has its own detail view:  */
/* budgets assigned to it and an expense plan with dates.              */

const freshGoalsState = () => ({
  openId: null,
  detail: null,
  budgets: [], // every budget in brief, for the "assign" dropdown
  expensePosition: { page: 1, page_size: 5 },
});
let goalsState = freshGoalsState();

function goalBadge(goal) {
  const s = goal.summary;
  if (goal.is_achieved) return badge("Achieved", "green");
  if (s.is_overdue) return badge("Overdue", "red");
  if (s.days_left === null) return `<span class="text-xs text-slate-500">No deadline</span>`;
  const days = s.days_left === 1 ? "1 day left" : `${s.days_left} days left`;
  return `<span class="whitespace-nowrap text-xs text-slate-500">${days}</span>`;
}

function progressBar(goal) {
  const done = goal.is_achieved || goal.summary.progress_pct >= 100;
  return `
    <div class="h-2 overflow-hidden rounded-full bg-slate-100">
      <div class="h-full rounded-full ${done ? "bg-emerald-500" : "bg-blue-500"}" style="width: ${goal.summary.progress_pct}%"></div>
    </div>`;
}

// Name, target and plan: used by "new goal", the list's edit button and the detail view.
function goalFields(goal) {
  return {
    name: {
      name: "name",
      label: "Goal",
      maxLength: 100,
      placeholder: "e.g. Trip to Japan",
      required: true,
      requiredMessage: "Give the goal a name.",
      value: goal?.name,
      span: "sm:col-span-2",
    },
    target: {
      name: "target_amount",
      label: "Target amount",
      type: "number",
      min: 0.01,
      step: "0.01",
      placeholder: "0.00",
      required: true,
      requiredMessage: "Enter a target amount greater than 0.",
      minMessage: "Enter a target amount greater than 0.",
      value: goal?.target_amount,
    },
    deadline: {
      name: "target_date",
      label: "Target date",
      type: "date",
      optional: true,
      nullable: true,
      min: goal?.start_date,
      value: goal?.target_date,
      validate: (date, values) => {
        const start = values.start_date || goal?.start_date;
        return date && date < start ? "The target date can't be before the start date." : "";
      },
    },
    plan: {
      name: "plan",
      label: "Plan",
      type: "textarea",
      rows: 2,
      maxLength: 2000,
      placeholder: "How will you reach it?",
      optional: true,
      nullable: true,
      value: goal?.plan,
      span: "col-span-full",
    },
  };
}

const goalsPage = createCrudPage($("goals-list-view"), {
  title: "Goals",
  description: "Save for something: assign budgets to it and plan its expenses.",
  addLabel: "New goal",
  permission: "goals",
  service: Services.goals,
  table: {
    columns: [
      {
        label: "Goal",
        sortKey: "name",
        render: (g) => `<button type="button" data-action="open" data-id="${g.id}" class="block text-left font-medium text-blue-600 hover:underline">${escapeHtml(g.name)}</button>${goalBadge(g)}`,
      },
      {
        label: "Progress",
        sortKey: "target_amount",
        render: (g) => `<div class="min-w-48">${progressBar(g)}<p class="mt-1 text-xs text-slate-500">${money(g.summary.funded_amount)} of ${money(g.target_amount)} &middot; ${g.summary.progress_pct}%</p></div>`,
      },
      {
        label: "Target date",
        sortKey: "target_date",
        render: (g) => (g.target_date ? `<span class="whitespace-nowrap">${formatDay(g.target_date)}</span>` : `<span class="text-slate-400">None</span>`),
      },
      {
        label: "Save per month",
        align: "right",
        render: (g) => (g.summary.monthly_needed ? money(g.summary.monthly_needed) : "&mdash;"),
      },
    ],
    controls: [
      searchControl("Search goals"),
      {
        name: "is_achieved",
        type: "select",
        label: "Status",
        options: [
          { value: "", label: "All goals" },
          { value: "false", label: "Open" },
          { value: "true", label: "Achieved" },
        ],
      },
    ],
    pageSizes: [10, 25, 50],
    emptyText: "No goals yet. Create one, assign a budget to it, and plan its expenses.",
  },
  actions: [{ name: "open", label: "Open goal", icon: "arrow-right", onClick: (g) => openGoal(g.id) }],
  form: (goal) => {
    const f = goalFields(goal);
    const start = {
      name: "start_date",
      label: "Starts",
      type: "date",
      required: true,
      requiredMessage: "Pick a start date.",
      value: goal?.start_date || todayIso(),
      disabled: Boolean(goal), // fixed once created
    };
    return {
      title: goal ? "Edit goal" : "New goal",
      submitLabel: goal ? "Save changes" : "Create goal",
      fields: [f.name, f.target, start, f.deadline, f.plan],
      toPayload: ({ start_date, ...values }) => (goal ? values : { ...values, start_date }),
    };
  },
  onSaved: (saved, goal) => {
    if (!goal) openGoal(saved.id); // go straight to the new goal
  },
  confirmDelete: () => "Delete this goal and its expense plan? Your budgets are kept.",
});

function showGoalList() {
  $("goal-detail").classList.add("hidden");
  $("goals-list-view").classList.remove("hidden");
  goalsPage.load();
}

async function loadGoals() {
  const id = goalsState.openId;
  if (!id) return showGoalList();
  try {
    const goal = await Services.goals.get(id);
    await showGoal(goal);
  } catch (err) {
    if (err.message === "Unauthorized") return;
    goalsState.openId = null;
    showGoalList();
    goalsPage.showError(err.message);
  }
}

function openGoal(id) {
  goalsState = { ...freshGoalsState(), openId: id };
  return loadGoals();
}

// Draw a goal the server just returned (budget assignments may have changed with it).
async function showGoal(goal) {
  const budgets = await Services.budgets.options();
  if (goalsState.openId !== goal.id) return; // the user moved on while this was loading
  goalsState.budgets = budgets;
  renderGoalDetail(goal);
}

const statTile = (label, value, hint = "") => `
  <div class="panel">
    <p class="text-sm text-slate-500">${label}</p>
    <p class="text-xl font-semibold">${value}</p>
    ${hint ? `<p class="mt-0.5 text-xs text-slate-500">${hint}</p>` : ""}
  </div>`;

function goalBudgetsHtml(goal) {
  // A budget funds one goal, so ones already assigned can't be picked again.
  const available = goalsState.budgets.filter((b) => b.goal_id === null);
  const rows = goal.budgets
    .map(
      (b) => `
      <li class="flex items-center gap-3 py-2">
        ${iconTile("piggy-bank")}
        <span class="min-w-0 flex-1 truncate font-medium">${escapeHtml(b.name)}</span>
        <span class="font-medium">${money(b.current_amount)}</span>
        <button type="button" class="btn-icon" data-needs="goals:edit" data-unassign-budget="${b.id}" aria-label="Remove from goal" title="Remove from goal">
          <i class="bi bi-x-lg"></i>
        </button>
      </li>`
    )
    .join("");
  const picker = available.length
    ? `<form data-form="assign-budget" data-needs="goals:edit" class="mt-3 flex gap-2">
         <select name="budget_id" class="input" aria-label="Budget to assign">
           ${available.map((b) => `<option value="${b.id}">${escapeHtml(b.name)} (${money(b.current_amount)})</option>`).join("")}
         </select>
         <button type="submit" class="btn-primary shrink-0">Assign</button>
       </form>`
    : `<p class="mt-3 text-sm text-slate-500">${
        goalsState.budgets.length ? "All your budgets are already assigned to goals." : "Create a budget first on the Budgets page."
      }</p>`;
  return `
    <section class="panel">
      <h3 class="mb-1 text-lg font-semibold">Budgets</h3>
      <p class="mb-2 text-sm text-slate-500">The money in these budgets counts toward this goal.</p>
      ${goal.budgets.length ? `<ul class="divide-y divide-slate-100">${rows}</ul>` : `<p class="text-sm text-slate-500">No budgets assigned yet.</p>`}
      ${picker}
    </section>`;
}

function goalExpensesHtml(goal) {
  const s = goal.summary;
  const gap =
    Number(s.unplanned_amount) < 0
      ? `<span class="text-red-600">${money(Math.abs(s.unplanned_amount))} over your target</span>`
      : `${money(s.unplanned_amount)} not yet planned`;
  return `
    <section class="panel min-w-0 lg:col-span-2">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-lg font-semibold">Expense plan</h3>
        <p class="text-sm text-slate-500">${money(s.planned_total)} planned &middot; ${money(s.paid_total)} paid &middot; ${gap}</p>
      </div>
      <div data-part="expense-form" data-needs="goals:edit" class="mb-4 rounded-xl bg-slate-50 p-3"></div>
      <div data-part="expense-table"></div>
    </section>`;
}

function mountExpenseTable(host, goal) {
  const today = todayIso();
  const table = createDataTable(host, {
    // The goal already carries all its expenses, so pages are cut here.
    fetchPage: async (query) => {
      const result = pageOfArray(goal.expenses, query);
      goalsState.expensePosition = { page: result.page, page_size: result.page_size };
      return result;
    },
    pageSizes: [5, 10, 25],
    emptyText: "No expenses yet. Add what you'll need to pay for, and when.",
    columns: [
      {
        label: "Paid",
        render: (e) => `<input type="checkbox" data-paid-expense="${e.id}" ${e.is_paid ? "checked" : ""} ${can("goals", "edit") ? "" : "disabled"} class="size-4 rounded border-slate-300" aria-label="Mark as paid" />`,
      },
      {
        label: "Expense",
        render: (e) => `<p class="font-medium ${e.is_paid ? "text-slate-400 line-through" : ""}">${escapeHtml(e.description)}</p>${e.notes ? `<p class="text-xs text-slate-500">${escapeHtml(e.notes)}</p>` : ""}`,
      },
      {
        label: "Date",
        render: (e) => {
          if (!e.planned_date) return `<span class="text-slate-400">No date</span>`;
          const late = !e.is_paid && e.planned_date < today;
          return `<span class="whitespace-nowrap ${late ? "font-medium text-red-600" : "text-slate-600"}">${formatDay(e.planned_date)}${late ? " (overdue)" : ""}</span>`;
        },
      },
      {
        label: "Amount",
        align: "right",
        render: (e) => `<span class="whitespace-nowrap font-semibold">${money(e.amount)}</span>`,
      },
    ],
    actions: [
      {
        name: "delete",
        label: "Delete expense",
        icon: "trash",
        needs: "goals:edit",
        onClick: (e) => {
          if (!confirm("Delete this expense from the plan?")) return;
          goalAction(() => Services.goals.removeExpense(goal.id, e.id));
        },
      },
    ],
  });
  table.goTo(goalsState.expensePosition);
}

function mountExpenseForm(host, goal) {
  createDynamicForm(host, {
    layout: "grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4",
    inlineActions: true,
    submitLabel: "Add expense",
    submitIcon: "plus-lg",
    fields: [
      { ...descriptionField(undefined, "e.g. Flights"), label: "Expense", requiredMessage: "Enter what the expense is." },
      amountField(),
      {
        name: "planned_date",
        label: "Planned date",
        type: "date",
        optional: true,
        nullable: true,
        min: goal.start_date,
        max: goal.target_date || undefined,
      },
      { name: "notes", label: "Notes", maxLength: 500, optional: true, nullable: true, span: "sm:col-span-2 lg:col-span-3" },
    ],
    onSubmit: async (values) => {
      const updated = await Services.goals.addExpense(goal.id, values);
      // Show the page the new expense landed on (they are ordered by date).
      const newest = Math.max(...updated.expenses.map((e) => e.id));
      const index = updated.expenses.findIndex((e) => e.id === newest);
      const size = goalsState.expensePosition.page_size;
      goalsState.expensePosition.page = Math.floor(index / size) + 1;
      await showGoal(updated);
    },
  });
}

function mountGoalEditForm(host, goal) {
  const f = goalFields(goal);
  createDynamicForm(host, {
    layout: "grid gap-3",
    submitLabel: "Save changes",
    fields: [f.name, f.target, f.deadline, f.plan].map((field) => ({ ...field, span: "" })),
    onSubmit: async (values) => showGoal(await Services.goals.update(goal.id, values)),
  });
}

function renderGoalDetail(goal) {
  goalsState.detail = goal;
  const s = goal.summary;
  const dates = goal.target_date
    ? `${formatDay(goal.start_date)} &rarr; ${formatDay(goal.target_date)}`
    : `Started ${formatDay(goal.start_date)} &middot; no deadline`;
  const monthly = s.monthly_needed
    ? statTile("Save per month", money(s.monthly_needed), `to finish by ${formatDay(goal.target_date)}`)
    : statTile(
        "Save per month",
        "&mdash;",
        goal.is_achieved ? "Goal achieved" : Number(s.remaining_to_fund) === 0 ? "Fully funded" : s.is_overdue ? "Past the target date" : "Set a target date for a plan"
      );

  $("goal-detail").innerHTML = `
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-3">
        <button type="button" data-action="back" class="btn-icon" aria-label="Back to goals"><i class="bi bi-arrow-left"></i></button>
        <h2 class="truncate text-2xl font-semibold">${escapeHtml(goal.name)}</h2>
        ${goalBadge(goal)}
      </div>
      <div class="flex gap-2">
        <button type="button" data-action="toggle-achieved" data-needs="goals:edit" class="btn-secondary">
          <i class="bi bi-${goal.is_achieved ? "arrow-counterclockwise" : "check2-circle"} mr-1"></i>${goal.is_achieved ? "Reopen" : "Mark achieved"}
        </button>
        <button type="button" data-action="delete-goal" data-needs="goals:delete" class="btn-outline-danger"><i class="bi bi-trash mr-1"></i>Delete</button>
      </div>
    </div>

    <p id="goal-detail-error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>

    <section class="panel mb-4">
      ${progressBar(goal)}
      <p class="mt-2 text-sm"><span class="font-semibold">${money(s.funded_amount)}</span>
        <span class="text-slate-500">funded of ${money(goal.target_amount)} &middot; ${s.progress_pct}%</span></p>
    </section>

    <div class="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      ${statTile("Target", money(goal.target_amount), dates)}
      ${statTile("Still to fund", money(s.remaining_to_fund), s.days_left === null ? "" : s.days_left >= 0 ? `${s.days_left} days left` : `${-s.days_left} days past the date`)}
      ${monthly}
      ${statTile("Planned expenses", money(s.planned_total), `${money(s.paid_total)} paid`)}
    </div>

    <div class="mb-4 grid gap-4 lg:grid-cols-3">
      ${goalExpensesHtml(goal)}
      <div class="space-y-4">
        ${goalBudgetsHtml(goal)}
        <section class="panel">
          <h3 class="mb-2 text-lg font-semibold">Plan</h3>
          <p class="whitespace-pre-line text-sm ${goal.plan ? "" : "text-slate-500"}">${goal.plan ? escapeHtml(goal.plan) : "No plan written yet."}</p>
          <details class="mt-3" data-needs="goals:edit">
            <summary class="cursor-pointer text-sm font-medium text-blue-600">Edit goal</summary>
            <div data-part="edit-form" class="mt-3"></div>
          </details>
        </section>
      </div>
    </div>`;

  const part = (name) => $("goal-detail").querySelector(`[data-part="${name}"]`);
  mountExpenseForm(part("expense-form"), goal);
  mountExpenseTable(part("expense-table"), goal);
  mountGoalEditForm(part("edit-form"), goal);

  $("goals-list-view").classList.add("hidden");
  $("goal-detail").classList.remove("hidden");
}

function showGoalDetailError(message) {
  const el = $("goal-detail-error");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}

// Run a goal change made by a button; it returns the refreshed goal, which is then redrawn.
async function goalAction(request) {
  try {
    await showGoal(await request());
  } catch (err) {
    if (err.message !== "Unauthorized") showGoalDetailError(err.message);
  }
}

$("goal-detail").addEventListener("click", async (e) => {
  const id = goalsState.openId;
  const action = e.target.closest("[data-action]")?.dataset.action;
  const unassign = e.target.closest("[data-unassign-budget]");

  if (action === "back") {
    goalsState.openId = null;
    return loadGoals();
  }
  if (action === "toggle-achieved") {
    const achieved = !goalsState.detail.is_achieved;
    return goalAction(() => Services.goals.update(id, { is_achieved: achieved }));
  }
  if (action === "delete-goal") {
    if (!confirm("Delete this goal and its expense plan? Your budgets are kept.")) return;
    try {
      await Services.goals.remove(id);
      goalsState.openId = null;
      await loadGoals();
    } catch (err) {
      if (err.message !== "Unauthorized") showGoalDetailError(err.message);
    }
    return;
  }
  if (unassign) {
    return goalAction(() => Services.goals.unassignBudget(id, unassign.dataset.unassignBudget));
  }
});

// Ticking an expense as paid
$("goal-detail").addEventListener("change", (e) => {
  const box = e.target.closest("[data-paid-expense]");
  if (!box) return;
  goalAction(() =>
    Services.goals.updateExpense(goalsState.openId, box.dataset.paidExpense, { is_paid: box.checked })
  );
});

$("goal-detail").addEventListener("submit", (e) => {
  const form = e.target.closest('form[data-form="assign-budget"]');
  if (!form) return;
  e.preventDefault();
  goalAction(() =>
    Services.goals.assignBudget(goalsState.openId, Number(form.elements.budget_id.value))
  );
});

/* ---------------------------- profile ----------------------------- */
/* Who you are signed in as: edit your details, change your password.  */
/* `currentUser`, `logout()` and `showAuthInfo()` come from app.js.    */

const fullName = (user) => `${user.first_name} ${user.last_name}`;
const initialsOf = (user) => `${user.first_name[0] || ""}${user.last_name[0] || ""}`.toUpperCase();
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

function profileSummaryHtml(user) {
  const since = new Date(user.date_created).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  return `
    <span class="flex size-14 shrink-0 items-center justify-center rounded-full bg-blue-600 text-lg font-semibold text-white" aria-hidden="true">${escapeHtml(initialsOf(user))}</span>
    <div class="min-w-0">
      <p class="truncate text-lg font-semibold">${escapeHtml(fullName(user))}</p>
      <p class="truncate text-sm text-slate-500">${escapeHtml(user.email)}</p>
      <p class="text-xs text-slate-400">Member since ${since}</p>
    </div>`;
}

async function loadProfile() {
  const view = $("view-profile");
  try {
    currentUser = await Services.users.me(); // not the copy from login: it may have changed
  } catch (err) {
    if (err.message === "Unauthorized") return;
    view.textContent = err.message;
    return;
  }

  view.innerHTML = `
    <div class="page">
      <section class="panel">
        <div data-part="header"></div>
        <div data-part="summary" class="mb-6 flex items-center gap-4 rounded-xl bg-slate-50 p-4"></div>
        <p data-part="info" class="mb-4 hidden rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status"></p>
        <div class="grid gap-8 lg:grid-cols-2">
          <div>
            <h3 class="mb-4 text-lg font-semibold">Account details</h3>
            <div data-part="details"></div>
          </div>
          <div>
            <h3 class="mb-1 text-lg font-semibold">Change password</h3>
            <p class="mb-4 text-sm text-slate-500">You will be signed out everywhere afterwards.</p>
            <div data-part="password"></div>
          </div>
          <div data-part="google-section" class="hidden">
            <h3 class="mb-1 text-lg font-semibold">Google sign-in</h3>
            <p data-part="google-text" class="mb-4 text-sm text-slate-500"></p>
            <div data-part="google"></div>
          </div>
        </div>
      </section>
    </div>`;
  const part = (name) => view.querySelector(`[data-part="${name}"]`);
  const showInfo = (message) => {
    part("info").textContent = message;
    part("info").classList.toggle("hidden", !message);
  };

  createPageHeader(part("header"), { title: "Profile", description: "Your account details and password." });
  part("summary").innerHTML = profileSummaryHtml(currentUser);
  // Only offered when the server has Firebase settings.
  function showGoogle() {
    if (!firebase) return;
    part("google-section").classList.remove("hidden");
    part("google").replaceChildren();
    if (currentUser.google_connected) {
      part("google-text").textContent = "Connected. You can sign in with Google or your password.";
      return;
    }
    part("google-text").textContent = `Sign in with the Google account for ${currentUser.email} too.`;
    createDynamicForm(part("google"), {
      layout: "grid gap-4",
      submitLabel: "Connect Google",
      submitIcon: "google",
      fields: [
        { name: "current_password", label: "Current password", type: "password", maxLength: 128, autocomplete: "current-password", required: true, requiredMessage: "Enter your current password." },
      ],
      onSubmit: async ({ current_password }) => {
        let idToken;
        try {
          idToken = await googleIdToken();
        } catch (err) {
          const message = googleErrorMessage(err);
          if (message) throw new Error(message);
          return;
        }
        currentUser = await Services.users.connectGoogle({ id_token: idToken, current_password });
        showGoogle();
        showInfo("Google connected.");
      },
    });
  }
  showGoogle();

  // The server stores emails lowercased, so a change of capitals alone isn't a change.
  const emailChanged = (email) => email.toLowerCase() !== currentUser.email.toLowerCase();

  createDynamicForm(part("details"), {
    layout: "grid gap-4 sm:grid-cols-2",
    submitLabel: "Save changes",
    submitIcon: "check-lg",
    fields: [
      { name: "first_name", label: "First name", maxLength: 50, autocomplete: "given-name", required: true, requiredMessage: "Enter your first name.", value: currentUser.first_name },
      { name: "last_name", label: "Last name", maxLength: 50, autocomplete: "family-name", required: true, requiredMessage: "Enter your last name.", value: currentUser.last_name },
      {
        name: "email",
        label: "Email",
        type: "email",
        maxLength: 255,
        autocomplete: "email",
        required: true,
        requiredMessage: "Enter your email.",
        value: currentUser.email,
        span: "sm:col-span-2",
        validate: (email) => (EMAIL_PATTERN.test(email) ? "" : "Enter a valid email address."),
      },
      {
        name: "current_password",
        label: "Current password",
        type: "password",
        maxLength: 128,
        autocomplete: "current-password",
        required: true,
        requiredMessage: "Enter your current password to change your email.",
        span: "sm:col-span-2",
      },
    ],
    // The password is only asked for (and sent) when the email is being changed.
    onChange: ({ email }, form) => form.setHidden("current_password", !emailChanged(email)),
    onSubmit: async ({ current_password, ...values }, form) => {
      if (emailChanged(values.email)) values.current_password = current_password;
      currentUser = await Services.users.updateMe(values);
      form.set({ email: currentUser.email, current_password: "" });
      form.setHidden("current_password", true);
      $("user-name").textContent = fullName(currentUser);
      part("summary").innerHTML = profileSummaryHtml(currentUser);
      showInfo("Profile updated.");
    },
  });

  const password = createDynamicForm(part("password"), {
    layout: "grid gap-4",
    submitLabel: "Change password",
    submitIcon: "key",
    fields: [
      { name: "current_password", label: "Current password", type: "password", maxLength: 128, autocomplete: "current-password", required: true, requiredMessage: "Enter your current password." },
      {
        name: "new_password",
        label: "New password",
        type: "password",
        maxLength: 128,
        autocomplete: "new-password",
        required: true,
        requiredMessage: "Enter a new password.",
        validate: (value) => (value.length < 8 ? "Use at least 8 characters." : ""),
      },
      {
        name: "confirm_password",
        label: "Confirm new password",
        type: "password",
        maxLength: 128,
        autocomplete: "new-password",
        required: true,
        requiredMessage: "Confirm your new password.",
        validate: (value, all) => (value !== all.new_password ? "The passwords don't match." : ""),
      },
    ],
    onSubmit: async ({ current_password, new_password }) => {
      await Services.users.changePassword({ current_password, new_password });
      // The server signed every session out, so leave the app and ask for the new password.
      logout("", false);
      showAuthInfo("Password changed. Log in with your new password.");
    },
  });
  password.setHint("new_password", "At least 8 characters.");
}


/* ----------------------- users, roles, pages ---------------------- */

// Administrators only (the API enforces it). Every delete here is a soft delete.

const createdColumn = {
  label: "Created",
  sortKey: "date",
  render: (row) => `<span class="whitespace-nowrap text-slate-500">${new Date(row.date_created).toLocaleDateString()}</span>`,
};
const statusColumn = {
  label: "Status",
  render: (row) => (row.is_active ? badge("Active", "green") : badge("Deleted", "gray")),
};
const fullNameOf = (user) => `${user.first_name} ${user.last_name}`;

// Downloads the whole list (not just the page on screen) with the table's search and sort.
async function downloadList(list, format, { search, sort_by, sort_dir }) {
  const file = await Services.reports.list(list, format, {
    search,
    sort_by,
    sort_dir,
    tz_offset_minutes: -new Date().getTimezoneOffset(),
  });
  saveFile(file, `${list}-${todayIso()}.${format}`);
}

const exportActions = (list) =>
  [
    { format: "pdf", label: "Print PDF", icon: "printer" },
    { format: "csv", label: "Export CSV", icon: "filetype-csv" },
  ].map(({ format, label, icon }) => ({
    label,
    icon,
    className: "btn-secondary",
    onClick: (page) => downloadList(list, format, page.table.lastQuery()),
  }));

// The extra row button on a deleted row.
const restoreAction = (service) => ({
  name: "restore",
  label: "Restore",
  icon: "arrow-counterclockwise",
  visible: (row) => !row.is_active,
  onClick: async (row, page) => {
    await service.restore(row.id);
    page.load();
  },
});

const isActive = (row) => row.is_active;
const isSelf = (row) => row?.id === currentUser.id;

const accountsPage = createCrudPage($("view-accounts"), {
  title: "User management",
  description: "Add people, change their details and assign their role. Deleting an account stops it signing in; its data is kept.",
  addLabel: "New user",
  service: Services.accounts,
  headerActions: exportActions("accounts"),
  table: {
    columns: [
      { label: "Name", sortKey: "name", render: (a) => `<span class="font-medium">${escapeHtml(fullNameOf(a))}</span>` },
      { label: "Email", sortKey: "email", render: (a) => escapeHtml(a.email) },
      { label: "Role", render: (a) => (a.role ? badge(a.role) : '<span class="text-slate-400">None</span>') },
      createdColumn,
      statusColumn,
    ],
    controls: [searchControl("Search users")],
    emptyText: "No users yet.",
  },
  editable: isActive,
  deletable: (a) => a.is_active && !isSelf(a),
  actions: [restoreAction(Services.accounts)],
  form: async (user) => {
    const roles = await Services.roles.options();
    // Their role may have been deleted: then one has to be chosen.
    const current = roles.find((r) => r.name === user?.role)?.id;
    const nameField = (name, label, value) => ({
      name,
      label,
      maxLength: 50,
      required: true,
      requiredMessage: `Enter a ${label.toLowerCase()}.`,
      value,
    });
    return {
      title: user ? "Edit user" : "New user",
      submitLabel: user ? "Save changes" : "Create user",
      submitIcon: user ? "check-lg" : "plus-lg",
      layout: "grid gap-4 sm:grid-cols-2",
      fields: [
        nameField("first_name", "First name", user?.first_name),
        nameField("last_name", "Last name", user?.last_name),
        {
          name: "email",
          label: "Email",
          type: "email",
          maxLength: 255,
          autocomplete: "off",
          required: true,
          requiredMessage: "Enter an email.",
          validate: (email) => (EMAIL_PATTERN.test(email) ? "" : "Enter a valid email address."),
          value: user?.email,
        },
        {
          name: "role_id",
          label: "Role",
          type: "select",
          options: [{ value: "", label: "Choose a role" }, ...roles.map((r) => ({ value: r.id, label: r.name }))],
          value: user ? current : roles.find((r) => r.name === "User")?.id,
          required: true,
          requiredMessage: "Choose a role.",
          disabled: isSelf(user), // you can't change your own
        },
        ...(user
          ? []
          : [
              {
                name: "password",
                label: "Temporary password",
                type: "password",
                maxLength: 128,
                autocomplete: "new-password",
                required: true,
                requiredMessage: "Enter a password.",
                validate: (value) => (value.length < 8 ? "Use at least 8 characters." : ""),
                span: "sm:col-span-2",
              },
            ]),
      ],
      toPayload: ({ role_id, ...values }) =>
        isSelf(user) ? values : { ...values, role_id: Number(role_id) },
    };
  },
  onSaved: (saved) => {
    if (!isSelf(saved)) return;
    currentUser = { ...currentUser, first_name: saved.first_name, last_name: saved.last_name, email: saved.email };
    $("user-name").textContent = fullNameOf(currentUser);
  },
  confirmDelete: (a) => `Delete ${fullNameOf(a)}'s account (${a.email})? They will be signed out.`,
});

/* A role's permissions: one row per page, one checkbox per action. */
const ACTION_LABELS = { view: "View", create: "Create", edit: "Edit", delete: "Delete" };

async function openPermissions(role, page) {
  const rows = await Services.roles.permissions(role.id);
  const panel = element("form", { noValidate: true });
  const cell = (row, action) =>
    row.actions.includes(action)
      ? `<input type="checkbox" class="size-4 rounded border-slate-300" data-page="${row.page}" data-grant="${action}"
           ${row.granted.includes(action) ? "checked" : ""} aria-label="${ACTION_LABELS[action]} ${escapeHtml(row.name)}" />`
      : `<span class="text-slate-300" title="Not used on this page">&ndash;</span>`;
  panel.innerHTML = `
    <h3 class="mb-1 text-lg font-semibold">Permissions for ${escapeHtml(role.name)}</h3>
    <p class="mb-3 text-sm text-slate-500">What people with this role can open and do. Everyone keeps their Profile; Users, Roles and Pages are for Admin only.</p>
    <div class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="text-slate-500">
          <tr><th class="py-2 pr-4 font-medium">Page</th>${PAGE_ACTIONS.map((a) => `<th class="px-4 py-2 text-center font-medium">${ACTION_LABELS[a]}</th>`).join("")}</tr>
        </thead>
        <tbody>${rows
          .map(
            (row) => `
          <tr class="border-t border-slate-200">
            <td class="py-2 pr-4 font-medium">${escapeHtml(row.name)} ${row.page_active ? "" : badge("Page deleted", "gray")}</td>
            ${PAGE_ACTIONS.map((a) => `<td class="px-4 py-2 text-center">${cell(row, a)}</td>`).join("")}
          </tr>`
          )
          .join("")}</tbody>
      </table>
    </div>
    <p data-part="permission-error" class="mt-3 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
    <div class="mt-3 flex gap-2">
      <button type="submit" class="btn-primary"><i class="bi bi-check-lg mr-1"></i>Save permissions</button>
      <button type="button" class="btn-secondary" data-action="cancel">Cancel</button>
    </div>`;

  // Nothing can be done on a page you can't open, so the boxes follow each other.
  panel.addEventListener("change", ({ target }) => {
    const boxes = [...panel.querySelectorAll(`input[data-page="${target.dataset.page}"]`)];
    if (target.dataset.grant === "view") {
      if (!target.checked) boxes.forEach((box) => (box.checked = false));
    } else if (target.checked) {
      boxes.find((box) => box.dataset.grant === "view").checked = true;
    }
  });
  panel.querySelector('[data-action="cancel"]').addEventListener("click", page.closeForm);
  panel.addEventListener("submit", async (e) => {
    e.preventDefault();
    const permissions = Object.fromEntries(
      rows.map((row) => [
        row.page,
        [...panel.querySelectorAll(`input[data-page="${row.page}"]:checked`)].map((box) => box.dataset.grant),
      ])
    );
    const submit = panel.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await Services.roles.setPermissions(role.id, permissions);
      page.closeForm();
      page.showInfo(`Saved what ${role.name} can do.`);
    } catch (err) {
      submit.disabled = false;
      if (err.message === "Unauthorized") return;
      const error = panel.querySelector('[data-part="permission-error"]');
      error.textContent = err.message;
      error.classList.remove("hidden");
    }
  });
  page.showPanel(panel);
}

const BUILT_IN_ROLES = ["Admin", "User"]; // the server refuses to rename or delete these

const rolesPage = createCrudPage($("view-roles"), {
  title: "Roles",
  description: "Create roles and choose what each can do on every page. Assign them under Users. Deleted roles can be restored.",
  addLabel: "New role",
  service: Services.roles,
  showNew: "last",
  headerActions: exportActions("roles"),
  table: {
    columns: [
      { label: "Role", sortKey: "name", render: (r) => `<span class="font-medium">${escapeHtml(r.name)}</span>` },
      { label: "Description", render: (r) => escapeHtml(r.description) },
      createdColumn,
      statusColumn,
    ],
    controls: [searchControl("Search roles")],
    emptyText: "No roles yet.",
  },
  editable: isActive,
  deletable: (r) => r.is_active && !BUILT_IN_ROLES.includes(r.name),
  actions: [
    {
      name: "permissions",
      label: "Permissions",
      icon: "key",
      visible: (r) => r.is_active && r.name !== "Admin", // Admin always has everything
      onClick: openPermissions,
    },
    restoreAction(Services.roles),
  ],
  form: (role) => ({
    title: role ? "Edit role" : "New role",
    submitLabel: role ? "Save changes" : "Create role",
    submitIcon: role ? "check-lg" : "plus-lg",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [
      {
        name: "name",
        label: "Name",
        maxLength: 50,
        required: true,
        requiredMessage: "Enter a role name.",
        value: role?.name,
        disabled: BUILT_IN_ROLES.includes(role?.name),
      },
      {
        name: "description",
        label: "Description",
        maxLength: 255,
        required: true,
        requiredMessage: "Say what the role is for.",
        value: role?.description,
      },
    ],
  }),
  onSaved: (saved, role, page) => {
    if (!role) page.showInfo(`"${saved.name}" can't open anything yet. Use its key button to give it permissions.`);
  },
  confirmDelete: (r) =>
    `Delete the "${r.name}" role? Anyone who has it loses access until you give them another or restore it.`,
});

// A deleted or restored page leaves or rejoins the sidebar at once.
const thenRefreshAccess = (change) => async (id) => {
  await change(id);
  applyAccess(await Services.users.access());
};

const pagesPage = createReadOnlyTable($("view-pages"), {
  title: "Pages",
  description: "Every page of the app, and how often it is opened. A deleted page is hidden from everyone; its data is kept.",
  fetchPage: Services.pages.page,
  columns: [
    { label: "Page", sortKey: "name", render: (p) => `<span class="font-medium">${escapeHtml(p.name)}</span>` },
    { label: "Times opened", align: "right", render: (p) => String(p.visits) },
    {
      label: "Last opened",
      render: (p) =>
        p.last_opened
          ? `<span class="whitespace-nowrap text-slate-500">${utcDate(p.last_opened).toLocaleString()}</span>`
          : '<span class="text-slate-400">Never</span>',
    },
    statusColumn,
  ],
  controls: [searchControl("Search pages")],
  pageSizes: [10, 25, 50],
  emptyText: "No pages yet.",
  softDelete: {
    remove: thenRefreshAccess(Services.pages.remove),
    restore: thenRefreshAccess(Services.pages.restore),
    visible: (p) => !p.locked,
    confirm: (p) => `Delete the ${p.name} page? Nobody can open it until you restore it.`,
  },
});

/* --------------------------- audit logs --------------------------- */

// What a request did, in words. Sign-in routes are named; the rest go by their HTTP method.
const AUDIT_ROUTES = {
  "/auth/login": "Log in",
  "/auth/logout": "Log out",
  "/auth/refresh": "Session renewed",
  "/auth/forgot-password": "Forgot password",
  "/auth/reset-password": "Reset password",
  "/users/me/password": "Change password",
};
const AUDIT_METHODS = { GET: "View", POST: "Create", PUT: "Update", PATCH: "Update", DELETE: "Delete" };

function auditAction({ method, path }) {
  if (AUDIT_ROUTES[path]) return AUDIT_ROUTES[path];
  return path.endsWith("/restore") ? "Restore" : AUDIT_METHODS[method] || method;
}

// The query and body that were sent, on one line; hover for all of it. Secrets arrive redacted.
function auditDetails({ query, body }) {
  const sent = { ...query, ...(body && typeof body === "object" ? body : {}) };
  const text = Object.keys(sent).length ? JSON.stringify(sent) : typeof body === "string" ? body : "";
  return `<span class="block max-w-32 truncate text-slate-500" title="${escapeHtml(text)}">${escapeHtml(text)}</span>`;
}

const auditPage = createReadOnlyTable($("view-audit"), {
  title: "Audit logs",
  description: "Who viewed and changed what, including sign-ins and password requests. Newest first.",
  fetchPage: Services.auditLogs.page,
  columns: [
    {
      label: "When",
      sortKey: "date",
      render: (log) => `<span class="whitespace-nowrap text-slate-500">${utcDate(log.date_created).toLocaleString()}</span>`,
    },
    {
      label: "User",
      render: (log) =>
        log.sent_by_email ? escapeHtml(log.sent_by_email) : '<span class="text-slate-400">Not signed in</span>',
    },
    { label: "Action", render: (log) => `<span class="whitespace-nowrap font-medium">${escapeHtml(auditAction(log.payload))}</span>` },
    { label: "Request", render: (log) => `<code class="text-xs">${escapeHtml(`${log.payload.method} ${log.payload.path}`)}</code>` },
    { label: "Details", render: (log) => auditDetails(log.payload) },
    {
      label: "Result",
      render: (log) => badge(`${log.success ? "OK" : "Failed"} ${log.payload.status_code}`, log.success ? "green" : "gray"),
    },
  ],
  controls: [searchControl("Search requests")],
  pageSizes: [10, 25, 50],
  emptyText: "Nothing has been recorded yet.",
});

/* ------------------------------ reset ----------------------------- */

// Called on logout, so the next person to sign in starts clean.
function resetPages() {
  for (const page of [transactionPage, cardsPage, banksPage, budgetsPage, recurringPage, goalsPage]) {
    page.reset();
  }
  dashboardTable.reset();
  rolesPage.reset();
  accountsPage.reset();
  pagesPage.reset();
  auditPage.reset();
  dashboardCards.reset();
  $("dashboard-cards").replaceChildren();
  summaryRequestId += 1;
  transactionCount = 0;
  for (const card of Object.values(statCards)) card.set(money(0));
  showTransactionsError("");
  goalsState = freshGoalsState();
  $("goal-detail").replaceChildren();
  $("view-profile").replaceChildren();
  lastCatchUp = 0;
}

/* ------------------------------ start ----------------------------- */

boot(); // defined in app.js; started here so every page exists first
