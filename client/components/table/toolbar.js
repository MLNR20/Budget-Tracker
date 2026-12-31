import { createCombobox } from "../combobox.js";
import { element } from "../../core/dom.js";

// The controls above a data table: its filter dropdowns, the start date and the order button.
// Holds what was chosen; the table asks for it with params() and redraws when told to.

/*
 * createTableToolbar({ controls, usualDirection, onChange(), onReverse() })
 *   controls         // [{ name, type: "search" | "select", label, options }]
 *   startDate        // false for rows that have no date
 *   usualDirection   // "asc" | "desc": how the server orders the list unasked
 */
export function createTableToolbar({ controls = [], startDate = true, usualDirection = "asc", onChange, onReverse }) {
  const search = controls.find((c) => c.type === "search");
  const selects = controls.filter((c) => c.type === "select");
  const options = new Map(selects.map((c) => [c.name, c.options]));
  const comboboxes = new Map(); // the filter dropdowns on screen, by name

  let filters = {}; // chosen values of the filter dropdowns
  let dateFrom = ""; // "yyyy-mm-dd": only rows dated on or after it
  let direction = null; // "asc" | "desc" once the order button is used
  let dateInput = null;
  let orderButton = null;

  function filterBox(control) {
    const box = createCombobox({
      label: control.label,
      options: options.get(control.name),
      value: filters[control.name] ?? "",
      onChange: (value) => {
        filters[control.name] = value;
        onChange();
      },
    });
    comboboxes.set(control.name, box);
    return box.element;
  }

  function startDateBox() {
    const wrapper = element("label", { className: "flex items-center gap-2" });
    const text = element("span", { text: "Start date:" });
    dateInput = element("input", { type: "date", className: "table-control px-3" });
    dateInput.value = dateFrom;
    dateInput.addEventListener("change", () => {
      if (dateInput.value && dateInput.value < "1900") return; // the year is still being typed
      dateFrom = dateInput.value;
      onChange();
    });
    wrapper.append(text, dateInput);
    return wrapper;
  }

  function showDirection(dir) {
    const [icon, label] =
      (dir || usualDirection) === "desc" ? ["sort-down", "Descending"] : ["sort-up-alt", "Ascending"];
    orderButton.innerHTML = `<i class="bi bi-${icon}" aria-hidden="true"></i><span>${label}</span>`;
    orderButton.setAttribute("aria-label", `Order: ${label.toLowerCase()}. Click to reverse.`);
  }

  function orderToggle() {
    orderButton = element("button", { type: "button", className: "table-control flex cursor-pointer items-center gap-2 px-3 hover:bg-slate-100" });
    showDirection(direction);
    orderButton.addEventListener("click", () => onReverse());
    return orderButton;
  }

  function showValues() {
    if (dateInput) dateInput.value = dateFrom;
    for (const [name, box] of comboboxes) box.value = filters[name] ?? "";
  }

  function clear() {
    filters = {};
    dateFrom = "";
    direction = null;
    showValues();
  }

  return {
    search,
    elements: () => [...selects.map(filterBox), ...(startDate ? [startDateBox()] : []), orderToggle()],
    // The part of a page request these controls decide.
    params: () => ({
      sort_dir: direction,
      date_from: dateFrom || null,
      tz_offset_minutes: dateFrom ? -new Date().getTimezoneOffset() : null,
      ...filters,
    }),
    showDirection,
    // Flip the direction now in use; returns the new one.
    reverse(current) {
      direction = (current || usualDirection) === "asc" ? "desc" : "asc";
      return direction;
    },
    values: () => ({ ...filters }),
    set(changes) {
      Object.assign(filters, changes);
      showValues();
    },
    clear,
    setOptions(name, list) {
      options.set(name, list);
      comboboxes.get(name)?.setOptions(list);
    },
    // The table is going away: forget the choices and the elements.
    discard() {
      comboboxes.clear();
      dateInput = null;
      orderButton = null;
      clear();
    },
  };
}
