import { createCombobox } from "../combobox.js";
import { element } from "../../core/dom.js";

// The controls above a data table: its filter dropdowns and the start date.
// Holds what was chosen; the table asks for it with params() and redraws when told to.

/*
 * createTableToolbar({ controls, onChange() })
 *   controls         // [{ name, type: "search" | "select", label, options }]
 *   startDate        // false for rows that have no date
 */
export function createTableToolbar({ controls = [], startDate = true, onChange }) {
  const search = controls.find((c) => c.type === "search");
  const selects = controls.filter((c) => c.type === "select");
  const options = new Map(selects.map((c) => [c.name, c.options]));
  const comboboxes = new Map(); // the filter dropdowns on screen, by name

  let filters = {}; // chosen values of the filter dropdowns
  let dateFrom = ""; // "yyyy-mm-dd": only rows dated on or after it
  let dateInput = null;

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

  function showValues() {
    if (dateInput) dateInput.value = dateFrom;
    for (const [name, box] of comboboxes) box.value = filters[name] ?? "";
  }

  function clear() {
    filters = {};
    dateFrom = "";
    showValues();
  }

  return {
    search,
    elements: () => [...selects.map(filterBox), ...(startDate ? [startDateBox()] : [])],
    // The part of a page request these controls decide.
    params: () => ({
      date_from: dateFrom || null,
      tz_offset_minutes: dateFrom ? -new Date().getTimezoneOffset() : null,
      ...filters,
    }),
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
      clear();
    },
  };
}
