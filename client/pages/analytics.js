import { Services } from "../api/services.js";
import { createPage } from "../components/page.js";
import { createStatCard } from "../components/stat-card.js";
import { CHART_COLORS, charts, upsertChart } from "../core/charts.js";
import { $, element, escapeHtml, money } from "../core/dom.js";
import { onShow, onSignOut } from "../core/views.js";
import { cents } from "./shared.js";

/* The Analytics page. For now it covers cards: how your money is spread across them. */

/* ---------------------------- analytics --------------------------- */

const analyticsPage = createPage($("view-analytics"), {
  title: "Analytics",
  description: "How your money is spread across your cards.",
});

// Stat cards and charts have their own boxes, so they replace the page's single card.
const analyticsBody = element("div", { className: "pb-8" });
analyticsBody.innerHTML = `
  <p data-part="error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
  <div data-part="totals" class="mb-4 grid gap-4 sm:grid-cols-3"></div>
  <p data-part="empty" class="panel hidden text-center text-slate-500">No cards yet. Split a budget into cards on the Budgets page.</p>
  <div data-part="charts" class="hidden gap-4 lg:grid-cols-2">
    <section class="panel min-w-0">
      <h3 class="mb-3 font-semibold">Money on each card</h3>
      <div class="relative h-64"><canvas id="chart-card-amounts" role="img" aria-label="Bar chart of the money on each card"></canvas></div>
    </section>
    <section class="panel min-w-0">
      <h3 class="mb-3 font-semibold">Card money by budget</h3>
      <div class="relative h-64"><canvas id="chart-card-budgets" role="img" aria-label="Doughnut chart of card money by budget"></canvas></div>
    </section>
    <section class="panel min-w-0 lg:col-span-2">
      <h3 class="mb-1 font-semibold">Share of its budget</h3>
      <ul data-part="shares" class="divide-y divide-slate-100"></ul>
    </section>
  </div>`;
analyticsPage.panel.replaceWith(analyticsBody);

const analyticsPart = (name) => analyticsBody.querySelector(`[data-part="${name}"]`);

const analyticsCards = {
  money: createStatCard(analyticsPart("totals"), { label: "Money on cards", icon: "wallet2", tone: "blue" }),
  count: createStatCard(analyticsPart("totals"), { label: "Cards", icon: "credit-card" }),
  average: createStatCard(analyticsPart("totals"), { label: "Average per card", icon: "calculator" }),
};

let analyticsRequestId = 0; // so a slow, older response can't overwrite a newer one

// Every card, a page at a time (the server sends at most 100).
async function allCards() {
  const cards = [];
  for (let page = 1; ; page += 1) {
    const result = await Services.cards.page({ page, page_size: 100 });
    cards.push(...result.items);
    if (page >= result.pages) return cards;
  }
}

function showAnalyticsError(message) {
  analyticsPart("error").textContent = message;
  analyticsPart("error").classList.toggle("hidden", !message);
}

function shareRow(card) {
  const total = Number(card.budget_amount);
  const share = total > 0 ? Math.round((Number(card.amount) / total) * 100) : 0;
  return `
    <li class="py-3">
      <div class="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span class="min-w-0"><span class="font-medium">${escapeHtml(card.name)}</span>
          <span class="text-slate-500">&middot; ${escapeHtml(card.budget_name)}</span></span>
        <span class="whitespace-nowrap">${money(card.amount)} <span class="text-slate-500">(${share}%)</span></span>
      </div>
      <div class="h-2 overflow-hidden rounded-full bg-slate-100">
        <div class="h-full rounded-full bg-blue-600" style="width: ${Math.min(share, 100)}%"></div>
      </div>
    </li>`;
}

function renderAnalytics(cards) {
  const sorted = [...cards].sort((a, b) => Number(b.amount) - Number(a.amount));
  const sum = sorted.reduce((total, card) => cents(total + Number(card.amount)), 0);
  analyticsCards.money.set(money(sum));
  analyticsCards.count.set(String(sorted.length));
  analyticsCards.average.set(money(sorted.length ? sum / sorted.length : 0));

  analyticsPart("empty").classList.toggle("hidden", sorted.length > 0);
  analyticsPart("charts").classList.toggle("hidden", !sorted.length);
  analyticsPart("charts").classList.toggle("grid", sorted.length > 0);
  analyticsPart("shares").innerHTML = sorted.map(shareRow).join("");
  if (!sorted.length) return;

  const colors = (labels) => labels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]);
  const names = sorted.map((card) => card.name);
  upsertChart("cardAmounts", "chart-card-amounts", {
    type: "bar",
    data: { labels: names, datasets: [{ label: "Money", data: sorted.map((c) => Number(c.amount)), backgroundColor: colors(names) }] },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${money(ctx.parsed.y)}` } } },
      scales: { y: { beginAtZero: true, ticks: { callback: (v) => money(v) } } },
    },
  });

  const budgets = new Map(); // budget id -> { name, total }
  for (const card of sorted) {
    const budget = budgets.get(card.budget_id) || { name: card.budget_name, total: 0 };
    budget.total = cents(budget.total + Number(card.amount));
    budgets.set(card.budget_id, budget);
  }
  const labels = [...budgets.values()].map((b) => b.name);
  upsertChart("cardBudgets", "chart-card-budgets", {
    type: "doughnut",
    data: { labels, datasets: [{ data: [...budgets.values()].map((b) => b.total), backgroundColor: colors(labels) }] },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${money(ctx.parsed)}` } } },
    },
  });
}

async function loadAnalytics() {
  const requestId = ++analyticsRequestId;
  try {
    const cards = await allCards();
    if (requestId !== analyticsRequestId) return;
    showAnalyticsError("");
    renderAnalytics(cards);
  } catch (err) {
    if (requestId === analyticsRequestId && err.message !== "Unauthorized") showAnalyticsError(err.message);
  }
}

function resetAnalytics() {
  analyticsRequestId += 1;
  showAnalyticsError("");
  for (const card of Object.values(analyticsCards)) card.set("");
  analyticsPart("shares").replaceChildren();
  analyticsPart("charts").classList.add("hidden");
  analyticsPart("empty").classList.add("hidden");
  for (const key of ["cardAmounts", "cardBudgets"]) {
    charts[key]?.destroy();
    charts[key] = null;
  }
}

onShow("analytics", loadAnalytics);
onSignOut(resetAnalytics);
