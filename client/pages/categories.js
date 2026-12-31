import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, escapeHtml } from "../core/dom.js";
import { onShow, onSignOut } from "../core/views.js";
import { refreshDashboardNumbers } from "./dashboard.js";
import { searchControl, utcDate } from "./shared.js";

/* The Categories page: what the user files transactions under. */

const categoriesPage = createCrudPage($("view-categories"), {
  title: "Categories",
  description: "Your own categories for transactions.",
  addLabel: "New category",
  permission: "categories",
  service: Services.categories,
  table: {
    columns: [
      { label: "Category", sortKey: "name", render: (c) => `<span class="font-medium">${escapeHtml(c.name)}</span>` },
      { label: "Added", sortKey: "date", render: (c) => utcDate(c.date_created).toLocaleDateString() },
    ],
    controls: [searchControl("Search categories")],
    emptyText: "No categories yet. Click New category to add one.",
  },
  form: (category) => ({
    title: category ? "Rename category" : "New category",
    submitLabel: category ? "Save changes" : "Add category",
    submitIcon: category ? "check-lg" : "plus-lg",
    fields: [
      {
        name: "name",
        label: "Name",
        maxLength: 50,
        placeholder: "e.g. Pets",
        required: true,
        requiredMessage: "Enter a category name.",
        value: category?.name,
        span: "sm:col-span-2",
      },
    ],
  }),
  confirmDelete: (c) => `Delete the category "${c.name}"? Transactions filed under it keep the name.`,
  onChanged: () => refreshDashboardNumbers(), // a rename shows in the totals by category
});

onShow("categories", () => categoriesPage.load());
onSignOut(() => categoriesPage.reset());
