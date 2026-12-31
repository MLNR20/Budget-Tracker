import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, escapeHtml, money } from "../core/dom.js";
import { CARD_ICONS, CARD_ICON_KEYWORDS, safeIcon } from "../core/icons.js";
import { can } from "../core/permissions.js";
import { onShow, onSignOut } from "../core/views.js";
import { amountField, balanceField, cents, iconTile, searchControl } from "./shared.js";

/* The Cards page. */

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

export const iconField = (value) => ({
  name: "icon",
  label: "Icon",
  type: "icons",
  options: CARD_ICONS,
  keywords: CARD_ICON_KEYWORDS,
  value: value && safeIcon(value),
});

export const cardNameField = (value) => ({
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
export async function bankFields(card = null) {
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
export const withBankId = (values) =>
  values.bank_id ? { ...values, bank_id: Number(values.bank_id) } : values;

export const confirmCardDelete = () => "Delete this card? Its amount goes back to the budget.";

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
      { label: "Budget", sortKey: "budget", render: (c) => escapeHtml(c.budget_name) },
      { label: "Bank", sortKey: "bank", render: (c) => (c.bank_name ? escapeHtml(c.bank_name) : '<span class="text-slate-400">&ndash;</span>') },
      {
        label: "Share of budget",
        sortKey: "share",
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
        sortKey: "balance",
        align: "right",
        render: (c) => `<span class="whitespace-nowrap">${money(c.balance)}</span>`,
      },
    ],
    controls: [
      searchControl("Search cards"),
      { name: "budget_id", type: "select", label: "Budget", options: budgetFilterOptions([]) },
    ],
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

onShow("cards", loadCardsView);
onSignOut(() => cardsPage.reset());
