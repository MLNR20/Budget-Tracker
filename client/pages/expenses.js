/* The admin's Expenses page: what every user spends. Read-only. */

/* ---------------------------- expenses ---------------------------- */

const EXPENSE_USERS = { value: "", label: "All users" };
const EXPENSE_CATEGORIES = { value: "", label: "All categories" };

$("view-expenses").innerHTML = `
  <div class="page space-y-4">
    <div data-part="totals" class="grid gap-4 sm:grid-cols-3"></div>
    <div data-part="list"></div>
  </div>`;

const expensePart = (name) => $("view-expenses").querySelector(`[data-part="${name}"]`);

const expenseCards = {
  total: createStatCard(expensePart("totals"), { label: "Total spent", icon: "cash-stack", tone: "red" }),
  month: createStatCard(expensePart("totals"), { label: "Spent this month", icon: "calendar3" }),
  count: createStatCard(expensePart("totals"), { label: "Expenses recorded", icon: "receipt" }),
};

// The table's filters, filled from the summary once it arrives.
const expenseControls = [
  searchControl("Search description or category"),
  { name: "user_id", type: "select", label: "User", options: [EXPENSE_USERS] },
  { name: "category", type: "select", label: "Category", options: [EXPENSE_CATEGORIES] },
];

const expenseTable = createDataTable(
  (() => {
    const list = expensePart("list");
    list.innerHTML = `
      <section class="panel">
        <div data-part="header"></div>
        <p data-part="error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
        <div data-part="table"></div>
      </section>`;
    createPageHeader(expensePart("header"), {
      title: "Expenses",
      description: "Every user's expenses, newest first.",
    });
    return expensePart("table");
  })(),
  {
    fetchPage: Services.expenses.page,
    onError: showExpensesError,
    columns: [
      {
        label: "Date",
        sortKey: "date",
        render: (e) => `<span class="whitespace-nowrap text-slate-500">${utcDate(e.date_created).toLocaleDateString()}</span>`,
      },
      {
        label: "User",
        render: (e) =>
          `<span class="font-medium">${escapeHtml(e.user_name)}</span><span class="block text-xs text-slate-500">${escapeHtml(e.user_email)}</span>`,
      },
      { label: "Description", sortKey: "description", render: (e) => escapeHtml(e.description) },
      { label: "Category", sortKey: "category", render: (e) => badge(e.category) },
      {
        label: "Amount",
        sortKey: "amount",
        align: "right",
        render: (e) => `<span class="whitespace-nowrap font-medium text-red-600">${money(e.amount)}</span>`,
      },
    ],
    controls: expenseControls,
    pageSizes: [10, 25, 50],
    emptyText: "No expenses have been recorded yet.",
  }
);

function showExpensesError(message) {
  expensePart("error").textContent = message;
  expensePart("error").classList.toggle("hidden", !message);
}

async function loadExpenses() {
  expenseTable.load();
  try {
    const summary = await Services.expenses.summary();
    if (!currentUser) return; // signed out meanwhile
    expenseCards.total.set(money(summary.total));
    expenseCards.month.set(money(summary.this_month));
    expenseCards.count.set(String(summary.count));
    expenseTable.setOptions("user_id", [
      EXPENSE_USERS,
      ...summary.users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` })),
    ]);
    expenseTable.setOptions("category", [EXPENSE_CATEGORIES, ...summary.categories]);
  } catch (err) {
    if (err.message !== "Unauthorized") showExpensesError(err.message);
  }
}

function resetExpenses() {
  showExpensesError("");
  expenseTable.reset();
  expenseTable.setOptions("user_id", [EXPENSE_USERS]);
  expenseTable.setOptions("category", [EXPENSE_CATEGORIES]);
  for (const card of Object.values(expenseCards)) card.set("");
}
