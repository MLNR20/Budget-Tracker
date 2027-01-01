import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, escapeHtml } from "../core/dom.js";
import { onShow, onSignOut } from "../core/views.js";
import { EMAIL_PATTERN, searchControl, utcDate } from "./shared.js";

/* The Debtors page: the people who owe you money. */

const day = (iso) => `<span class="whitespace-nowrap text-slate-500">${utcDate(iso).toLocaleDateString()}</span>`;

const PAYMENT_METHODS = { cash: "Cash", bank_transfer: "Bank transfer", e_wallet: "E-wallet", other: "Other" };

const textOrDash = (value) => (value ? escapeHtml(value) : '<span class="text-slate-400">&ndash;</span>');

const nameField = (name, label, value) => ({
  name,
  label,
  maxLength: 50,
  required: true,
  requiredMessage: `Enter a ${label.toLowerCase()}.`,
  validate: (typed) => (typed.trim() ? "" : `Enter a ${label.toLowerCase()}.`),
  value,
});

const debtorsPage = createCrudPage($("view-debtors"), {
  title: "Debtors",
  description: "The people who owe you money.",
  addLabel: "New debtor",
  permission: "debtors",
  service: Services.debtors,
  showNew: "last",
  table: {
    columns: [
      { label: "First name", sortKey: "first_name", render: (d) => `<span class="font-medium">${escapeHtml(d.first_name)}</span>` },
      { label: "Last name", sortKey: "last_name", render: (d) => `<span class="font-medium">${escapeHtml(d.last_name)}</span>` },
      { label: "Contact no.", sortKey: "contact_no", render: (d) => textOrDash(d.contact_no) },
      { label: "Email", sortKey: "email", render: (d) => textOrDash(d.email) },
      { label: "Relative", sortKey: "relative", render: (d) => textOrDash(d.relative) },
      { label: "Method of payment", sortKey: "payment_method", render: (d) => textOrDash(PAYMENT_METHODS[d.payment_method]) },
      { label: "Date created", sortKey: "date", render: (d) => day(d.date_created) },
      { label: "Date updated", sortKey: "updated", render: (d) => day(d.date_updated) },
    ],
    controls: [searchControl("Search debtors")],
    emptyText: "No debtors yet. Click New debtor to add one.",
  },
  form: (debtor) => ({
    title: debtor ? "Edit debtor" : "New debtor",
    submitLabel: debtor ? "Save changes" : "Create debtor",
    layout: "grid gap-4 sm:grid-cols-2",
    fields: [
      nameField("first_name", "First name", debtor?.first_name),
      nameField("last_name", "Last name", debtor?.last_name),
      {
        name: "contact_no",
        label: "Contact no.",
        maxLength: 20,
        placeholder: "e.g. 0917 123 4567",
        optional: true,
        nullable: true,
        validate: (typed) =>
          !typed || (/^\+?[0-9 ()-]{7,20}$/.test(typed.trim()) && typed.replace(/\D/g, "").length >= 7)
            ? ""
            : "Enter a contact number with at least 7 digits.",
        value: debtor?.contact_no,
      },
      {
        name: "email",
        label: "Email address",
        type: "email",
        maxLength: 255,
        optional: true,
        nullable: true,
        validate: (typed) => (!typed || EMAIL_PATTERN.test(typed) ? "" : "Enter a valid email address."),
        value: debtor?.email,
      },
      {
        name: "relative",
        label: "Relative",
        maxLength: 100,
        placeholder: "e.g. Maria Cruz (sister)",
        optional: true,
        nullable: true,
        value: debtor?.relative,
      },
      {
        name: "payment_method",
        label: "Method of payment",
        type: "select",
        optional: true,
        nullable: true,
        options: [
          { value: "", label: "Not set" },
          ...Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label })),
        ],
        value: debtor?.payment_method ?? "",
      },
    ],
  }),
  confirmDelete: (d) => `Delete the debtor "${d.first_name} ${d.last_name}" and their debts?`,
});

onShow("debtors", () => debtorsPage.load());
onSignOut(() => debtorsPage.reset());
