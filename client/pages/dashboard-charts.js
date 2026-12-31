import { api } from "../api/http.js";
import { makeTypeable } from "../components/combobox.js";
import { CHART_COLORS, upsertChart } from "../core/charts.js";
import { $, escapeHtml, money } from "../core/dom.js";

/* ------------------------------------------------------------------ */
/* Charts (pie, bar, line). Numbers come from GET /analytics, which    */
/* aggregates and filters on the server.                               */
/* ------------------------------------------------------------------ */

let chartsRequestId = 0; // so a slow, older response can't overwrite a newer one

function showChartsError(message) {
  $("charts-error").textContent = message;
  $("charts-error").classList.toggle("hidden", !message);
}

function chartFilterParams() {
  return {
    type: $("filter-type").value,
    group_by: $("filter-group").value,
    // Minutes east of UTC, so "today" on the server means today for this user.
    tz_offset_minutes: -new Date().getTimezoneOffset(),
    category: $("filter-category").value,
    date_from: $("filter-from").value,
    date_to: $("filter-to").value,
  };
}

// Keep the category dropdown in sync with the categories the user has actually used.
function fillCategoryFilter(categories) {
  const select = $("filter-category");
  const selected = select.value;
  select.innerHTML =
    `<option value="">All categories</option>` +
    categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  select.value = categories.includes(selected) ? selected : "";
}

function formatPeriod(period) {
  const [y, m, d] = period.split("-").map(Number);
  return d
    ? new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function renderCharts(data) {
  const hasData = data.count > 0;
  $("charts-empty").classList.toggle("hidden", hasData);
  for (const id of ["chart-pie", "chart-bar", "chart-line"]) {
    $(id).parentElement.classList.toggle("invisible", !hasData);
  }

  const typeLabel = { expense: "Expenses", income: "Income", all: "Transactions" }[$("filter-type").value];
  $("line-title").textContent = `${typeLabel} over time (${$("filter-group").value === "month" ? "monthly" : "daily"})`;

  const labels = data.by_category.map((c) => c.category);
  const totals = data.by_category.map((c) => Number(c.total));
  const colors = labels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]);
  const moneyTick = (v) => money(v);

  upsertChart("pie", "chart-pie", {
    type: "pie",
    data: { labels, datasets: [{ data: totals, backgroundColor: colors }] },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "right" },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.label}: ${money(ctx.parsed)} (${data.by_category[ctx.dataIndex].percent}%)`,
          },
        },
      },
    },
  });

  upsertChart("bar", "chart-bar", {
    type: "bar",
    data: { labels, datasets: [{ label: typeLabel, data: totals, backgroundColor: colors }] },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => ` ${money(ctx.parsed.y)}` } },
      },
      scales: { y: { beginAtZero: true, ticks: { callback: moneyTick } } },
    },
  });

  upsertChart("line", "chart-line", {
    type: "line",
    data: {
      labels: data.over_time.map((p) => formatPeriod(p.period)),
      datasets: [
        {
          label: typeLabel,
          data: data.over_time.map((p) => Number(p.total)),
          borderColor: CHART_COLORS[0],
          backgroundColor: "rgba(37, 99, 235, 0.12)",
          fill: true,
          tension: 0.25,
          pointRadius: data.over_time.length > 45 ? 0 : 3,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => ` ${money(ctx.parsed.y)}` } },
      },
      scales: {
        y: { beginAtZero: true, ticks: { callback: moneyTick } },
        x: { ticks: { maxTicksLimit: 12, maxRotation: 0 } },
      },
    },
  });
}

export async function loadCharts() {
  const requestId = ++chartsRequestId;
  try {
    const data = await api("/analytics", { params: chartFilterParams() });
    if (requestId !== chartsRequestId) return;
    showChartsError("");
    fillCategoryFilter(data.categories);
    renderCharts(data);
  } catch (err) {
    if (requestId === chartsRequestId && err.message !== "Unauthorized") showChartsError(err.message);
  }
}

document.querySelectorAll("#chart-filters select").forEach((select) => makeTypeable(select));
$("chart-filters").addEventListener("change", loadCharts);
$("chart-filters").addEventListener("submit", (e) => e.preventDefault());
$("filter-reset").addEventListener("click", () => {
  $("chart-filters").reset();
  loadCharts();
});
