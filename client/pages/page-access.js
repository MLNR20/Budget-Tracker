import { Services } from "../api/services.js";
import { createReadOnlyTable } from "../components/read-only-table.js";
import { $, escapeHtml } from "../core/dom.js";
import { applyAccess } from "../core/permissions.js";
import { onShow, onSignOut } from "../core/views.js";
import { searchControl, utcDate } from "./shared.js";
import { statusColumn } from "./users.js";

/* The admin's Pages page. */

const thenRefreshAccess = (change) => async (id) => {
  await change(id);
  applyAccess(await Services.users.access());
};

const pagesPage = createReadOnlyTable($("view-pages"), {
  title: "Pages",
  description: "Every page of the app and how often it's opened.",
  fetchPage: Services.pages.page,
  columns: [
    { label: "Page", sortKey: "name", render: (p) => `<span class="font-medium">${escapeHtml(p.name)}</span>` },
    { label: "Times opened", sortKey: "visits", align: "right", render: (p) => String(p.visits) },
    {
      label: "Last opened",
      sortKey: "last_opened",
      render: (p) =>
        p.last_opened
          ? `<span class="whitespace-nowrap text-slate-500">${utcDate(p.last_opened).toLocaleString()}</span>`
          : '<span class="text-slate-400">Never</span>',
    },
    statusColumn,
  ],
  controls: [searchControl("Search pages")],
  emptyText: "No pages yet.",
  softDelete: {
    remove: thenRefreshAccess(Services.pages.remove),
    restore: thenRefreshAccess(Services.pages.restore),
    visible: (p) => !p.locked,
    confirm: (p) => `Delete the ${p.name} page? Nobody can open it until you restore it.`,
  },
});

onShow("pages", () => pagesPage.load());
onSignOut(() => pagesPage.reset());
