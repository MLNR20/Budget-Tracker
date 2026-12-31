import { escapeHtml } from "../core/dom.js";
import { badge, signedAmount } from "./shared.js";

// What the Dashboard and Transactions tables share.

export const transactionColumns = {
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

export const categoryFilter = {
  name: "category",
  type: "select",
  label: "Category",
  options: [{ value: "", label: "All categories" }],
};

export const confirmTransactionDelete = (t) => `Delete the transaction "${t.description}"?`;
