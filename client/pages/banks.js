import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, escapeHtml } from "../core/dom.js";
import { safeIcon } from "../core/icons.js";
import { onShow, onSignOut } from "../core/views.js";
import { iconField } from "./cards.js";
import { MONEY_TABS, balanceField, iconTile, moneyHtml, searchControl, utcDate } from "./shared.js";

/* The Banks page. */

/* ----------------------------- banks ------------------------------ */

const banksPage = createCrudPage($("view-banks"), {
  title: "Banks",
  description: "The banks you keep your money in.",
  tabs: MONEY_TABS,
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
      { label: "Balance", sortKey: "balance", align: "right", render: (b) => moneyHtml(b.available) },
      {
        label: "Added",
        sortKey: "date",
        render: (b) => escapeHtml(utcDate(b.date_created).toLocaleDateString()),
      },
    ],
    controls: [searchControl("Search banks")],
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
      balanceField(bank?.balance),
    ],
  }),
  confirmDelete: (b) => `Delete the bank "${b.name}"?`,
});

onShow("banks", () => banksPage.load());
onSignOut(() => banksPage.reset());
