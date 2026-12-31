import { $ } from "./dom.js";

// Night mode. The colours are swapped in index.html under `html.dark`; this turns that class on
// and off, remembers the choice and keeps the charts readable. (The class is first set by the
// small script in <head>, so the page doesn't flash white while loading.)

const THEME_KEY = "budget-tracker-theme";
const CHART = {
  light: { text: "#666666", grid: "rgba(0, 0, 0, 0.1)", surface: "#ffffff" },
  dark: { text: "#b6c2d4", grid: "rgba(148, 163, 184, 0.2)", surface: "#111a2b" },
};

const button = $("theme-toggle");
const isDark = () => document.documentElement.classList.contains("dark");

function paintCharts() {
  if (!window.Chart) return;
  const colours = CHART[isDark() ? "dark" : "light"];
  window.Chart.defaults.color = colours.text;
  window.Chart.defaults.borderColor = colours.grid;
  window.Chart.defaults.elements.arc.borderColor = colours.surface; // the gaps between slices
  Object.values(window.Chart.instances).forEach((chart) => chart.update());
}

// The button shows where it would take you: the moon by day, the sun by night.
function showButton() {
  const label = isDark() ? "Switch to light mode" : "Switch to night mode";
  button.innerHTML = `<i class="bi bi-${isDark() ? "sun" : "moon"}" aria-hidden="true"></i>`;
  button.setAttribute("aria-label", label);
  button.title = label;
}

button.addEventListener("click", () => {
  document.documentElement.classList.toggle("dark");
  localStorage.setItem(THEME_KEY, isDark() ? "dark" : "light");
  showButton();
  paintCharts();
});

showButton();
paintCharts();
