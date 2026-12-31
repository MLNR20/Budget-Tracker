import { asOption, element } from "../core/dom.js";

/* ------------------------------------------------------------------ */
/* Combobox: a dropdown you can type in to narrow the choices          */
/* ------------------------------------------------------------------ */

let comboboxCount = 0;

/*
 * createCombobox({ label, options, value, onChange(value), inputClass, wrapperClass })
 * -> { element, input, value (get/set), setOptions(list) }
 * Typing narrows the list; only a listed option can be chosen. Arrows move, Enter chooses,
 * Escape gives up. Emptying the box chooses the "" (All …) option, if there is one.
 */
export function createCombobox({
  label, options = [], value = "", onChange, inputClass = "combobox-input", wrapperClass = "relative max-w-full",
}) {
  const id = `combobox-${++comboboxCount}`;
  const wrapper = element("div", { className: wrapperClass });
  const input = element("input", { type: "text", className: inputClass, autocomplete: "off", spellcheck: false });
  const arrow = element("i", { className: "bi bi-chevron-down pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500" });
  const list = element("ul", { className: "combobox-list hidden", id });
  for (const [name, text] of Object.entries({ role: "combobox", "aria-label": label, "aria-expanded": "false", "aria-controls": id, "aria-autocomplete": "list" })) {
    input.setAttribute(name, text);
  }
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", label);
  arrow.setAttribute("aria-hidden", "true");
  wrapper.append(input, arrow, list);

  let all = options.map(asOption);
  let chosen = String(value);
  let shown = []; // the options that match what has been typed
  let active = -1; // the one Enter would choose
  let search = ""; // what has been typed since the list opened

  const current = () => all.find((o) => String(o.value) === chosen) || all[0];
  const showChosen = () => {
    input.value = current()?.label ?? "";
  };
  const isOpen = () => !list.classList.contains("hidden");
  let following = null; // stops following the box, while the list is open

  // Placed against the window, so a popup or scrolling area around the box can't cut the list off.
  // It opens upwards when there is more room there.
  function place() {
    const box = input.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 12;
    const above = box.top - 12;
    const upwards = below < Math.min(240, list.scrollHeight) && above > below;
    list.style.minWidth = `${box.width}px`;
    list.style.maxHeight = `${Math.min(240, upwards ? above : below)}px`;
    list.style.top = upwards ? "auto" : `${box.bottom + 4}px`;
    list.style.bottom = upwards ? `${window.innerHeight - box.top + 4}px` : "auto";
    list.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - list.offsetWidth - 8))}px`;
  }

  function highlight(index) {
    active = shown.length ? (index + shown.length) % shown.length : -1;
    [...list.children].forEach((item, i) => (item.dataset.active = String(i === active)));
    const item = list.children[active];
    if (shown.length && item) {
      input.setAttribute("aria-activedescendant", item.id);
      item.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  function open(typed = "") {
    search = typed;
    const wanted = typed.trim().toLowerCase();
    shown = all.filter((o) => String(o.label).toLowerCase().includes(wanted));
    list.replaceChildren(
      ...shown.map((option, i) => {
        const item = element("li", { className: "combobox-option", id: `${id}-${i}`, text: option.label });
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(String(option.value) === chosen));
        item.addEventListener("mousedown", (e) => e.preventDefault()); // keep the focus on the box
        item.addEventListener("click", () => choose(option));
        return item;
      })
    );
    if (!shown.length) list.append(element("li", { className: "px-3 py-1.5 text-slate-500", text: "No matches" }));
    list.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
    place();
    if (!following) {
      following = new AbortController();
      const options = { capture: true, signal: following.signal };
      window.addEventListener("scroll", (e) => e.target !== list && place(), options);
      window.addEventListener("resize", place, options);
    }
    highlight(wanted ? 0 : Math.max(0, shown.findIndex((o) => String(o.value) === chosen)));
  }

  function close() {
    following?.abort();
    following = null;
    list.classList.add("hidden");
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    showChosen();
  }

  function choose(option) {
    const changed = String(option.value) !== chosen;
    chosen = String(option.value);
    close();
    if (changed) onChange?.(chosen);
  }

  // Opening selects the text, so typing replaces it.
  const openAll = () => {
    input.select();
    open();
  };
  // Tabbing or a form focusing it only selects the text; a click, typing or an arrow opens the list.
  input.addEventListener("focus", () => input.select());
  input.addEventListener("click", () => !isOpen() && openAll());
  // What is typed here is a search, not a value: surrounding forms mustn't treat it as a change.
  input.addEventListener("change", (e) => e.stopPropagation());
  input.addEventListener("input", (e) => {
    e.stopPropagation();
    open(input.value);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (isOpen()) highlight(active + (e.key === "ArrowDown" ? 1 : -1));
      else openAll();
    } else if (e.key === "Enter" && isOpen()) {
      e.preventDefault();
      if (shown[active]) choose(shown[active]);
    } else if (e.key === "Escape" && isOpen()) {
      e.preventDefault(); // close the list only, not the popup around it
      e.stopPropagation();
      close();
    }
  });
  input.addEventListener("blur", () => {
    const typed = input.value.trim().toLowerCase();
    const match = all.find((o) => (typed ? String(o.label).toLowerCase() === typed : o.value === ""));
    if (isOpen() && match) choose(match);
    else close();
  });

  showChosen();
  return {
    element: wrapper,
    input,
    get value() {
      return chosen;
    },
    set value(next) {
      chosen = String(next);
      showChosen();
    },
    setOptions(next) {
      all = next.map(asOption);
      if (isOpen()) open(search);
      else showChosen();
    },
  };
}

/*
 * Makes an ordinary <select> typeable. The select stays in the page, hidden, and still holds the
 * value: code keeps reading and setting it, and it still fires "input" and "change".
 */
const selectValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");

export function makeTypeable(select, { inputClass = "input pr-8 disabled:bg-slate-100 disabled:text-slate-500", wrapperClass = "relative min-w-0 w-full" } = {}) {
  if (select.syncCombobox) return;
  const listed = () => [...select.options].map((o) => ({ value: o.value, label: o.text }));
  const label = select.labels?.[0];
  const box = createCombobox({
    label: select.getAttribute("aria-label") || label?.textContent.trim() || "",
    options: listed(),
    value: select.value,
    inputClass,
    wrapperClass,
    onChange: (value) => {
      select.value = value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    },
  });
  if (label) {
    box.input.id = `combobox-for-${++comboboxCount}`;
    label.htmlFor = box.input.id;
  }
  if (select.dataset.pager) box.input.dataset.pager = select.dataset.pager; // keeps the pager's focus
  select.after(box.element);
  select.classList.add("hidden");

  // Follow whatever is done to the select: its value, options, disabled and error states.
  function syncValue() {
    box.value = select.value;
  }
  function syncState() {
    box.input.disabled = select.disabled;
    box.input.classList.toggle("border-red-500", select.classList.contains("border-red-500"));
    for (const name of ["aria-invalid", "aria-describedby"]) {
      if (select.hasAttribute(name)) box.input.setAttribute(name, select.getAttribute(name));
      else box.input.removeAttribute(name);
    }
  }
  select.syncCombobox = () => {
    box.setOptions(listed());
    syncValue();
    syncState();
  };
  Object.defineProperty(select, "value", {
    configurable: true,
    get: () => selectValue.get.call(select),
    set: (next) => {
      selectValue.set.call(select, next);
      syncValue();
    },
  });
  select.focus = (options) => box.input.focus(options);
  new MutationObserver(select.syncCombobox).observe(select, { childList: true, subtree: true, attributes: true });
  syncState();
}

// A form's reset() puts its selects back without telling anyone.
document.addEventListener(
  "reset",
  (e) => setTimeout(() => e.target.querySelectorAll("select").forEach((select) => select.syncCombobox?.())),
  true
);
