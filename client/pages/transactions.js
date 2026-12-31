/* The Transactions page and the expense export. */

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
    defaultDir: "desc", // newest first
    columns: Object.values(transactionColumns),
    controls: [searchControl("Search transactions"), TYPE_FILTER, categoryFilter],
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
