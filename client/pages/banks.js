/* The Banks page. */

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
