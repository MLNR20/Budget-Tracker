import { $ } from "./dom.js";

// Chart.js helpers shared by the Dashboard and Analytics.

export const CHART_COLORS = [
  "#2563eb", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6",
  "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#64748b",
];

export const charts = { pie: null, bar: null, line: null };

// Create the chart on first use, then just swap its data.
export function upsertChart(key, canvasId, config) {
  if (!window.Chart) return; // CDN blocked/offline: the rest of the dashboard still works
  if (charts[key]) {
    charts[key].data = config.data;
    charts[key].options = config.options;
    charts[key].update();
  } else {
    charts[key] = new Chart($(canvasId), config);
  }
}
