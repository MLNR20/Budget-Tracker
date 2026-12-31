import { Services } from "../api/services.js";
import { makeTypeable } from "../components/combobox.js";
import { createCrudPage } from "../components/crud-page.js";
import { createDynamicForm } from "../components/dynamic-form.js";
import { pageOfArray, sortedRows } from "../components/paged-list.js";
import { createDataTable } from "../components/table/data-table.js";
import { $, escapeHtml, money } from "../core/dom.js";
import { can } from "../core/permissions.js";
import { onShow, onSignOut } from "../core/views.js";
import {
  amountField,
  badge,
  descriptionField,
  formatDay,
  iconTile,
  searchControl,
  todayIso,
} from "./shared.js";

/* The Goals list and one goal's detail view. */

/* ----------------------------- goals ------------------------------ */
/* The list uses the page template. One goal has its own detail view:  */
/* budgets assigned to it and an expense plan with dates.              */

const freshGoalsState = () => ({
  openId: null,
  detail: null,
  budgets: [], // every budget in brief, for the "assign" dropdown
  expensePosition: { page: 1, page_size: 5 },
});
let goalsState = freshGoalsState();

function goalBadge(goal) {
  const s = goal.summary;
  if (goal.is_achieved) return badge("Achieved", "green");
  if (s.is_overdue) return badge("Overdue", "red");
  if (s.days_left === null) return `<span class="text-xs text-slate-500">No deadline</span>`;
  const days = s.days_left === 1 ? "1 day left" : `${s.days_left} days left`;
  return `<span class="whitespace-nowrap text-xs text-slate-500">${days}</span>`;
}

function progressBar(goal) {
  const done = goal.is_achieved || goal.summary.progress_pct >= 100;
  return `
    <div class="h-2 overflow-hidden rounded-full bg-slate-100">
      <div class="h-full rounded-full ${done ? "bg-emerald-500" : "bg-blue-500"}" style="width: ${goal.summary.progress_pct}%"></div>
    </div>`;
}

// Name, target and plan: used by "new goal", the list's edit button and the detail view.
function goalFields(goal) {
  return {
    name: {
      name: "name",
      label: "Goal",
      maxLength: 100,
      placeholder: "e.g. Trip to Japan",
      required: true,
      requiredMessage: "Give the goal a name.",
      value: goal?.name,
      span: "sm:col-span-2",
    },
    target: {
      name: "target_amount",
      label: "Target amount",
      type: "number",
      min: 0.01,
      step: "0.01",
      placeholder: "0.00",
      required: true,
      requiredMessage: "Enter a target amount greater than 0.",
      minMessage: "Enter a target amount greater than 0.",
      value: goal?.target_amount,
    },
    deadline: {
      name: "target_date",
      label: "Target date",
      type: "date",
      optional: true,
      nullable: true,
      min: goal?.start_date,
      value: goal?.target_date,
      validate: (date, values) => {
        const start = values.start_date || goal?.start_date;
        return date && date < start ? "The target date can't be before the start date." : "";
      },
    },
    plan: {
      name: "plan",
      label: "Plan",
      type: "textarea",
      rows: 2,
      maxLength: 2000,
      placeholder: "How will you reach it?",
      optional: true,
      nullable: true,
      value: goal?.plan,
      span: "col-span-full",
    },
  };
}

const goalsPage = createCrudPage($("goals-list-view"), {
  title: "Goals",
  description: "Save for something: assign budgets to it and plan its expenses.",
  addLabel: "New goal",
  permission: "goals",
  service: Services.goals,
  table: {
    columns: [
      {
        label: "Goal",
        sortKey: "name",
        render: (g) => `<button type="button" data-action="open" data-id="${g.id}" class="block text-left font-medium text-blue-600 hover:underline">${escapeHtml(g.name)}</button>${goalBadge(g)}`,
      },
      {
        label: "Progress",
        sortKey: "target_amount",
        render: (g) => `<div class="min-w-48">${progressBar(g)}<p class="mt-1 text-xs text-slate-500">${money(g.summary.funded_amount)} of ${money(g.target_amount)} &middot; ${g.summary.progress_pct}%</p></div>`,
      },
      {
        label: "Target date",
        sortKey: "target_date",
        render: (g) => (g.target_date ? `<span class="whitespace-nowrap">${formatDay(g.target_date)}</span>` : `<span class="text-slate-400">None</span>`),
      },
      {
        label: "Save per month",
        align: "right",
        render: (g) => (g.summary.monthly_needed ? money(g.summary.monthly_needed) : "&mdash;"),
      },
    ],
    controls: [
      searchControl("Search goals"),
      {
        name: "is_achieved",
        type: "select",
        label: "Status",
        options: [
          { value: "", label: "All goals" },
          { value: "false", label: "Open" },
          { value: "true", label: "Achieved" },
        ],
      },
    ],
    emptyText: "No goals yet. Create one, assign a budget to it, and plan its expenses.",
  },
  actions: [{ name: "open", label: "Open goal", icon: "arrow-right", onClick: (g) => openGoal(g.id) }],
  form: (goal) => {
    const f = goalFields(goal);
    const start = {
      name: "start_date",
      label: "Starts",
      type: "date",
      required: true,
      requiredMessage: "Pick a start date.",
      value: goal?.start_date || todayIso(),
      disabled: Boolean(goal), // fixed once created
    };
    return {
      title: goal ? "Edit goal" : "New goal",
      submitLabel: goal ? "Save changes" : "Create goal",
      fields: [f.name, f.target, start, f.deadline, f.plan],
      toPayload: ({ start_date, ...values }) => (goal ? values : { ...values, start_date }),
    };
  },
  onSaved: (saved, goal) => {
    if (!goal) openGoal(saved.id); // go straight to the new goal
  },
  confirmDelete: () => "Delete this goal and its expense plan? Your budgets are kept.",
});

function showGoalList() {
  $("goal-detail").classList.add("hidden");
  $("goals-list-view").classList.remove("hidden");
  goalsPage.load();
}

async function loadGoals() {
  const id = goalsState.openId;
  if (!id) return showGoalList();
  try {
    const goal = await Services.goals.get(id);
    await showGoal(goal);
  } catch (err) {
    if (err.message === "Unauthorized") return;
    goalsState.openId = null;
    showGoalList();
    goalsPage.showError(err.message);
  }
}

function openGoal(id) {
  goalsState = { ...freshGoalsState(), openId: id };
  return loadGoals();
}

// Draw a goal the server just returned (budget assignments may have changed with it).
async function showGoal(goal) {
  const budgets = await Services.budgets.options();
  if (goalsState.openId !== goal.id) return; // the user moved on while this was loading
  goalsState.budgets = budgets;
  renderGoalDetail(goal);
}

const statTile = (label, value, hint = "") => `
  <div class="panel">
    <p class="text-sm text-slate-500">${label}</p>
    <p class="text-xl font-semibold">${value}</p>
    ${hint ? `<p class="mt-0.5 text-xs text-slate-500">${hint}</p>` : ""}
  </div>`;

function goalBudgetsHtml(goal) {
  // A budget funds one goal, so ones already assigned can't be picked again.
  const available = goalsState.budgets.filter((b) => b.goal_id === null);
  const rows = goal.budgets
    .map(
      (b) => `
      <li class="flex items-center gap-3 py-2">
        ${iconTile("piggy-bank")}
        <span class="min-w-0 flex-1 truncate font-medium">${escapeHtml(b.name)}</span>
        <span class="font-medium">${money(b.current_amount)}</span>
        <button type="button" class="btn-icon" data-needs="goals:edit" data-unassign-budget="${b.id}" aria-label="Remove from goal" title="Remove from goal">
          <i class="bi bi-x-lg"></i>
        </button>
      </li>`
    )
    .join("");
  const picker = available.length
    ? `<form data-form="assign-budget" data-needs="goals:edit" class="mt-3 flex gap-2">
         <select name="budget_id" class="input" aria-label="Budget to assign">
           ${available.map((b) => `<option value="${b.id}">${escapeHtml(b.name)} (${money(b.current_amount)})</option>`).join("")}
         </select>
         <button type="submit" class="btn-primary shrink-0">Assign</button>
       </form>`
    : `<p class="mt-3 text-sm text-slate-500">${
        goalsState.budgets.length ? "All your budgets are already assigned to goals." : "Create a budget first on the Budgets page."
      }</p>`;
  return `
    <section class="panel">
      <h3 class="mb-1 text-lg font-semibold">Budgets</h3>
      <p class="mb-2 text-sm text-slate-500">The money in these budgets counts toward this goal.</p>
      ${goal.budgets.length ? `<ul class="divide-y divide-slate-100">${rows}</ul>` : `<p class="text-sm text-slate-500">No budgets assigned yet.</p>`}
      ${picker}
    </section>`;
}

function goalExpensesHtml(goal) {
  const s = goal.summary;
  const gap =
    Number(s.unplanned_amount) < 0
      ? `<span class="text-red-600">${money(Math.abs(s.unplanned_amount))} over your target</span>`
      : `${money(s.unplanned_amount)} not yet planned`;
  return `
    <section class="panel min-w-0 lg:col-span-2">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-lg font-semibold">Expense plan</h3>
        <p class="text-sm text-slate-500">${money(s.planned_total)} planned &middot; ${money(s.paid_total)} paid &middot; ${gap}</p>
      </div>
      <div data-part="expense-form" data-needs="goals:edit" class="mb-4 rounded-xl bg-slate-50 p-3"></div>
      <div data-part="expense-table"></div>
    </section>`;
}

function mountExpenseTable(host, goal) {
  const today = todayIso();
  const table = createDataTable(host, {
    // The goal already carries all its expenses, so pages are cut here.
    fetchPage: async ({ date_from, sort_by, sort_dir, ...query }) => {
      // They arrive in date order, undated ones last.
      const from = goal.expenses.filter((e) => !date_from || e.planned_date >= date_from);
      const list = sortedRows(from, sort_by || "planned_date", sort_dir);
      const result = pageOfArray(list, query);
      goalsState.expensePosition = { page: result.page, page_size: result.page_size };
      return result;
    },
    pageSize: 5,
    emptyText: "No expenses yet. Add what you'll need to pay for, and when.",
    columns: [
      {
        label: "Paid",
        sortKey: "is_paid",
        render: (e) => `<input type="checkbox" data-paid-expense="${e.id}" ${e.is_paid ? "checked" : ""} ${can("goals", "edit") ? "" : "disabled"} class="size-4 rounded border-slate-300" aria-label="Mark as paid" />`,
      },
      {
        label: "Expense",
        sortKey: "description",
        render: (e) => `<p class="font-medium ${e.is_paid ? "text-slate-400 line-through" : ""}">${escapeHtml(e.description)}</p>${e.notes ? `<p class="text-xs text-slate-500">${escapeHtml(e.notes)}</p>` : ""}`,
      },
      {
        label: "Date",
        sortKey: "planned_date",
        render: (e) => {
          if (!e.planned_date) return `<span class="text-slate-400">No date</span>`;
          const late = !e.is_paid && e.planned_date < today;
          return `<span class="whitespace-nowrap ${late ? "font-medium text-red-600" : "text-slate-600"}">${formatDay(e.planned_date)}${late ? " (overdue)" : ""}</span>`;
        },
      },
      {
        label: "Amount",
        sortKey: "amount",
        align: "right",
        render: (e) => `<span class="whitespace-nowrap font-semibold">${money(e.amount)}</span>`,
      },
    ],
    actions: [
      {
        name: "delete",
        label: "Delete expense",
        icon: "trash",
        needs: "goals:edit",
        onClick: (e) => {
          if (!confirm("Delete this expense from the plan?")) return;
          goalAction(() => Services.goals.removeExpense(goal.id, e.id));
        },
      },
    ],
  });
  table.goTo(goalsState.expensePosition);
}

function mountExpenseForm(host, goal) {
  createDynamicForm(host, {
    layout: "grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4",
    inlineActions: true,
    submitLabel: "Add expense",
    submitIcon: "plus-lg",
    fields: [
      { ...descriptionField(undefined, "e.g. Flights"), label: "Expense", requiredMessage: "Enter what the expense is." },
      amountField(),
      {
        name: "planned_date",
        label: "Planned date",
        type: "date",
        optional: true,
        nullable: true,
        min: goal.start_date,
        max: goal.target_date || undefined,
      },
      { name: "notes", label: "Notes", maxLength: 500, optional: true, nullable: true, span: "sm:col-span-2 lg:col-span-3" },
    ],
    onSubmit: async (values) => {
      const updated = await Services.goals.addExpense(goal.id, values);
      // Show the page the new expense landed on (they are ordered by date).
      const newest = updated.expenses.map((e) => e.id).sort().at(-1); // ids sort by age
      const index = updated.expenses.findIndex((e) => e.id === newest);
      const size = goalsState.expensePosition.page_size;
      goalsState.expensePosition.page = Math.floor(index / size) + 1;
      await showGoal(updated);
    },
  });
}

function mountGoalEditForm(host, goal) {
  const f = goalFields(goal);
  createDynamicForm(host, {
    layout: "grid gap-3",
    submitLabel: "Save changes",
    fields: [f.name, f.target, f.deadline, f.plan].map((field) => ({ ...field, span: "" })),
    onSubmit: async (values) => showGoal(await Services.goals.update(goal.id, values)),
  });
}

function renderGoalDetail(goal) {
  goalsState.detail = goal;
  const s = goal.summary;
  const dates = goal.target_date
    ? `${formatDay(goal.start_date)} &rarr; ${formatDay(goal.target_date)}`
    : `Started ${formatDay(goal.start_date)} &middot; no deadline`;
  const monthly = s.monthly_needed
    ? statTile("Save per month", money(s.monthly_needed), `to finish by ${formatDay(goal.target_date)}`)
    : statTile(
        "Save per month",
        "&mdash;",
        goal.is_achieved ? "Goal achieved" : Number(s.remaining_to_fund) === 0 ? "Fully funded" : s.is_overdue ? "Past the target date" : "Set a target date for a plan"
      );

  $("goal-detail").innerHTML = `
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-3">
        <button type="button" data-action="back" class="btn-icon" aria-label="Back to goals"><i class="bi bi-arrow-left"></i></button>
        <h2 class="truncate text-2xl font-semibold">${escapeHtml(goal.name)}</h2>
        ${goalBadge(goal)}
      </div>
      <div class="flex gap-2">
        <button type="button" data-action="toggle-achieved" data-needs="goals:edit" class="btn-secondary">
          <i class="bi bi-${goal.is_achieved ? "arrow-counterclockwise" : "check2-circle"} mr-1"></i>${goal.is_achieved ? "Reopen" : "Mark achieved"}
        </button>
        <button type="button" data-action="delete-goal" data-needs="goals:delete" class="btn-outline-danger"><i class="bi bi-trash mr-1"></i>Delete</button>
      </div>
    </div>

    <p id="goal-detail-error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>

    <section class="panel mb-4">
      ${progressBar(goal)}
      <p class="mt-2 text-sm"><span class="font-semibold">${money(s.funded_amount)}</span>
        <span class="text-slate-500">funded of ${money(goal.target_amount)} &middot; ${s.progress_pct}%</span></p>
    </section>

    <div class="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      ${statTile("Target", money(goal.target_amount), dates)}
      ${statTile("Still to fund", money(s.remaining_to_fund), s.days_left === null ? "" : s.days_left >= 0 ? `${s.days_left} days left` : `${-s.days_left} days past the date`)}
      ${monthly}
      ${statTile("Planned expenses", money(s.planned_total), `${money(s.paid_total)} paid`)}
    </div>

    <div class="mb-4 grid gap-4 lg:grid-cols-3">
      ${goalExpensesHtml(goal)}
      <div class="space-y-4">
        ${goalBudgetsHtml(goal)}
        <section class="panel">
          <h3 class="mb-2 text-lg font-semibold">Plan</h3>
          <p class="whitespace-pre-line text-sm ${goal.plan ? "" : "text-slate-500"}">${goal.plan ? escapeHtml(goal.plan) : "No plan written yet."}</p>
          <details class="mt-3" data-needs="goals:edit">
            <summary class="cursor-pointer text-sm font-medium text-blue-600">Edit goal</summary>
            <div data-part="edit-form" class="mt-3"></div>
          </details>
        </section>
      </div>
    </div>`;

  const part = (name) => $("goal-detail").querySelector(`[data-part="${name}"]`);
  mountExpenseForm(part("expense-form"), goal);
  mountExpenseTable(part("expense-table"), goal);
  mountGoalEditForm(part("edit-form"), goal);
  const picker = $("goal-detail").querySelector('[data-form="assign-budget"] select');
  if (picker) makeTypeable(picker);

  $("goals-list-view").classList.add("hidden");
  $("goal-detail").classList.remove("hidden");
}

function showGoalDetailError(message) {
  const el = $("goal-detail-error");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}

// Run a goal change made by a button; it returns the refreshed goal, which is then redrawn.
async function goalAction(request) {
  try {
    await showGoal(await request());
  } catch (err) {
    if (err.message !== "Unauthorized") showGoalDetailError(err.message);
  }
}

$("goal-detail").addEventListener("click", async (e) => {
  const id = goalsState.openId;
  const action = e.target.closest("[data-action]")?.dataset.action;
  const unassign = e.target.closest("[data-unassign-budget]");

  if (action === "back") {
    goalsState.openId = null;
    return loadGoals();
  }
  if (action === "toggle-achieved") {
    const achieved = !goalsState.detail.is_achieved;
    return goalAction(() => Services.goals.update(id, { is_achieved: achieved }));
  }
  if (action === "delete-goal") {
    if (!confirm("Delete this goal and its expense plan? Your budgets are kept.")) return;
    try {
      await Services.goals.remove(id);
      goalsState.openId = null;
      await loadGoals();
    } catch (err) {
      if (err.message !== "Unauthorized") showGoalDetailError(err.message);
    }
    return;
  }
  if (unassign) {
    return goalAction(() => Services.goals.unassignBudget(id, unassign.dataset.unassignBudget));
  }
});

// Ticking an expense as paid
$("goal-detail").addEventListener("change", (e) => {
  const box = e.target.closest("[data-paid-expense]");
  if (!box) return;
  goalAction(() =>
    Services.goals.updateExpense(goalsState.openId, box.dataset.paidExpense, { is_paid: box.checked })
  );
});

$("goal-detail").addEventListener("submit", (e) => {
  const form = e.target.closest('form[data-form="assign-budget"]');
  if (!form) return;
  e.preventDefault();
  goalAction(() =>
    Services.goals.assignBudget(goalsState.openId, form.elements.budget_id.value)
  );
});

onShow("goals", () => {
  goalsState.openId = null; // always land on the list
  loadGoals();
});
onSignOut(() => {
  goalsPage.reset();
  goalsState = freshGoalsState();
  $("goal-detail").replaceChildren();
});
