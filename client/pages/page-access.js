/* The admin's Pages page. */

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
