/* The Users page, and what the admin lists share. */

/* ----------------------- users, roles, pages ---------------------- */

// Administrators only (the API enforces it). Every delete here is a soft delete.

const createdColumn = {
  label: "Created",
  sortKey: "date",
  render: (row) => `<span class="whitespace-nowrap text-slate-500">${new Date(row.date_created).toLocaleDateString()}</span>`,
};
const statusColumn = {
  label: "Status",
  sortKey: "status",
  render: (row) => (row.is_active ? badge("Active", "green") : badge("Deleted", "gray")),
};
const fullNameOf = (user) => `${user.first_name} ${user.last_name}`;

// Downloads the whole list (not just the page on screen) with the table's search and sort.
async function downloadList(list, format, { search, sort_by, sort_dir, date_from }) {
  const file = await Services.reports.list(list, format, {
    search,
    sort_by,
    sort_dir,
    date_from,
    tz_offset_minutes: -new Date().getTimezoneOffset(),
  });
  saveFile(file, `${list}-${todayIso()}.${format}`);
}

// One "Export" dropdown holding both file types.
const exportActions = (list) => [
  {
    label: "Export",
    icon: "download",
    items: [
      { format: "pdf", label: "Print PDF", icon: "printer" },
      { format: "csv", label: "Export CSV", icon: "filetype-csv" },
    ].map(({ format, label, icon }) => ({
      label,
      icon,
      onClick: (page) => downloadList(list, format, page.table.lastQuery()),
    })),
  },
];

// The extra row button on a deleted row.
const restoreAction = (service) => ({
  name: "restore",
  label: "Restore",
  icon: "arrow-counterclockwise",
  visible: (row) => !row.is_active,
  onClick: async (row, page) => {
    await service.restore(row.id);
    page.load();
  },
});

const isActive = (row) => row.is_active;
const isSelf = (row) => row?.id === currentUser.id;

// Users and Roles share a tab bar under their headers.
const PEOPLE_TABS = [
  { view: "accounts", label: "Users", icon: "people" },
  { view: "roles", label: "Roles", icon: "shield-lock" },
];

const accountsPage = createCrudPage($("view-accounts"), {
  title: "User management",
  description: "Add, edit and remove people and their roles.",
  tabs: PEOPLE_TABS,
  addLabel: "New user",
  service: Services.accounts,
  headerActions: exportActions("accounts"),
  table: {
    columns: [
      { label: "Name", sortKey: "name", render: (a) => `<span class="font-medium">${escapeHtml(fullNameOf(a))}</span>` },
      { label: "Email", sortKey: "email", render: (a) => escapeHtml(a.email) },
      { label: "Role", sortKey: "role", render: (a) => (a.role ? badge(a.role) : '<span class="text-slate-400">None</span>') },
      createdColumn,
      statusColumn,
    ],
    controls: [searchControl("Search users")],
    emptyText: "No users yet.",
  },
  editable: isActive,
  deletable: (a) => a.is_active && !isSelf(a),
  actions: [restoreAction(Services.accounts)],
  form: async (user) => {
    const roles = await Services.roles.options();
    // Their role may have been deleted: then one has to be chosen.
    const current = roles.find((r) => r.name === user?.role)?.id;
    const nameField = (name, label, value) => ({
      name,
      label,
      maxLength: 50,
      required: true,
      requiredMessage: `Enter a ${label.toLowerCase()}.`,
      value,
    });
    return {
      title: user ? "Edit user" : "New user",
      submitLabel: user ? "Save changes" : "Create user",
      submitIcon: user ? "check-lg" : "plus-lg",
      layout: "grid gap-4 sm:grid-cols-2",
      fields: [
        nameField("first_name", "First name", user?.first_name),
        nameField("last_name", "Last name", user?.last_name),
        {
          name: "email",
          label: "Email",
          type: "email",
          maxLength: 255,
          autocomplete: "off",
          required: true,
          requiredMessage: "Enter an email.",
          validate: (email) => (EMAIL_PATTERN.test(email) ? "" : "Enter a valid email address."),
          value: user?.email,
        },
        {
          name: "role_id",
          label: "Role",
          type: "select",
          options: [{ value: "", label: "Choose a role" }, ...roles.map((r) => ({ value: r.id, label: r.name }))],
          value: user ? current : roles.find((r) => r.name === "User")?.id,
          required: true,
          requiredMessage: "Choose a role.",
          disabled: isSelf(user), // you can't change your own
        },
        ...(user
          ? []
          : [
              {
                name: "password",
                label: "Temporary password",
                type: "password",
                maxLength: 128,
                autocomplete: "new-password",
                required: true,
                requiredMessage: "Enter a password.",
                validate: (value) => (value.length < 8 ? "Use at least 8 characters." : ""),
                span: "sm:col-span-2",
              },
            ]),
      ],
      toPayload: ({ role_id, ...values }) =>
        isSelf(user) ? values : { ...values, role_id: Number(role_id) },
    };
  },
  onSaved: (saved) => {
    if (!isSelf(saved)) return;
    currentUser = { ...currentUser, first_name: saved.first_name, last_name: saved.last_name, email: saved.email };
    $("user-name").textContent = fullNameOf(currentUser);
  },
  confirmDelete: (a) => `Delete ${fullNameOf(a)}'s account (${a.email})? They will be signed out.`,
});
