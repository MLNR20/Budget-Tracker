import { $, element } from "./dom.js";
import { activeView, showView } from "./navigation.js";
import { can, navButtons } from "./permissions.js";
import { onSignOut, searchView, searchableViews } from "./views.js";

// The search box in the top bar: jump to a page by name, or look for something in a page's list.

const box = $("navbar-search");
const input = box.querySelector("input");
const list = box.querySelector("ul");

let choices = []; // [{ label, icon, run() }] for what is typed now
let active = 0; // the one Enter would choose

const pageName = (button) => button.dataset.name || button.title || button.textContent.trim();

function choicesFor(text) {
  const pages = navButtons().filter((b) => can(b.dataset.view));
  const wanted = text.toLowerCase();
  const goTo = pages
    .filter((b) => pageName(b).toLowerCase().includes(wanted))
    .map((b) => ({
      label: `Go to ${pageName(b)}`,
      icon: b.querySelector("i")?.className || "bi bi-arrow-right",
      run: () => showView(b.dataset.view),
    }));
  if (!text) return goTo;

  const here = activeView();
  const searchable = searchableViews();
  const lists = pages
    .filter((b) => searchable.includes(b.dataset.view))
    // The Dashboard's table repeats Transactions, so it is offered only while you are on it.
    .filter((b) => b.dataset.view !== "dashboard" || here === "dashboard")
    .sort((a, b) => (b.dataset.view === here) - (a.dataset.view === here)) // this page first
    .map((b) => ({
      label: `Search “${text}” in ${pageName(b)}`,
      icon: "bi bi-search",
      run: () => {
        showView(b.dataset.view);
        searchView(b.dataset.view, text);
      },
    }));
  return [...goTo, ...lists];
}

function close() {
  list.classList.add("hidden");
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function highlight(index) {
  active = (index + choices.length) % choices.length;
  [...list.children].forEach((item, i) => {
    item.dataset.active = String(i === active);
    item.setAttribute("aria-selected", String(i === active));
  });
  input.setAttribute("aria-activedescendant", list.children[active].id);
  list.children[active].scrollIntoView({ block: "nearest" });
}

function choose(choice) {
  input.value = "";
  input.blur();
  close();
  choice.run();
}

function open() {
  choices = choicesFor(input.value.trim());
  list.replaceChildren(
    ...choices.map((choice, i) => {
      const item = element("li", { className: "combobox-option flex items-center gap-2", id: `navbar-choice-${i}` });
      item.setAttribute("role", "option");
      const icon = element("i", { className: choice.icon });
      icon.setAttribute("aria-hidden", "true");
      item.append(icon, element("span", { className: "truncate", text: choice.label }));
      item.addEventListener("mousedown", (e) => e.preventDefault()); // keep the box focused
      item.addEventListener("click", () => choose(choice));
      return item;
    })
  );
  if (!choices.length) return close();
  list.classList.remove("hidden");
  input.setAttribute("aria-expanded", "true");
  highlight(0);
}

input.addEventListener("focus", open);
input.addEventListener("input", open);
input.addEventListener("blur", close);
input.addEventListener("keydown", (e) => {
  const isOpen = !list.classList.contains("hidden");
  if (e.key === "Escape") {
    input.value = "";
    return close();
  }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!isOpen) return open();
    return highlight(active + (e.key === "ArrowDown" ? 1 : -1));
  }
  if (e.key === "Enter" && isOpen) {
    e.preventDefault();
    choose(choices[active]);
  }
});

onSignOut(() => {
  input.value = "";
  close();
  list.replaceChildren();
});
