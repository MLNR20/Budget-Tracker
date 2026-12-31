import { api } from "../api/http.js";
import { makeTypeable } from "./combobox.js";
import { addPasswordToggle, setPasswordVisible } from "./password-toggle.js";
import { asOption, element, escapeHtml, fillSelect } from "../core/dom.js";

let componentCount = 0;
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_AMOUNT = 9999999999.99;

/* ------------------------------------------------------------------ */
/* Dynamic form: built from a list of field definitions                */
/* ------------------------------------------------------------------ */

/*
 * createDynamicForm(host, {
 *   title, submitLabel, submitIcon, cancelLabel,
 *   formClass, layout,          // classes for the <form> and for its field grid
 *   inlineActions,              // put the buttons in the grid, next to the fields
 *   fields: [{
 *     name, label, type,        // text | email | password | number | date | select | textarea | icons
 *     options,                  // select and icons
 *     value,                    // default value, or a function returning it
 *     disabled,
 *     required, requiredMessage, min, max, step, minMessage, minLength, maxLength,
 *     placeholder, rows,
 *     nullable,                 // send null instead of "" when left empty
 *     hideLabel, optional,      // label only for screen readers / "(optional)" suffix
 *     span,                     // grid classes for this field
 *     keywords,                 // icons: { icon: "extra words the search also matches" }
 *     validate(value, values),  // return an error message, or nothing
 *   }],
 *   onSubmit(values, form),     // may be async; a thrown error is shown in the form, or under
 *                               // the fields it names in `error.fields` ({ name: message })
 *   onCancel(), onChange(values, form),
 * })
 * A form with an "icons" field is split in two: the inputs on the left, and on the right the
 * icon choices under a search box.
 */
export function createDynamicForm(host, config) {
  const uid = `form${++componentCount}`;
  const form = element("form", { className: config.formClass || "", noValidate: true });
  const heading = element("h3", { className: "mb-4 text-lg font-semibold" });
  const grid = element("div", { className: config.layout || "grid gap-4" });
  const formError = element("p", {
    className: `col-span-full hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ${config.inlineActions ? "order-last" : ""}`,
  });
  formError.setAttribute("role", "alert");
  const actions = element("div", {
    className: config.inlineActions ? "flex gap-2 self-end" : "col-span-full flex gap-2",
  });
  const submit = element("button", {
    type: "submit",
    className: `btn-primary ${config.fullWidthSubmit ? "w-full" : ""}`,
  });
  const cancel = element("button", { type: "button", className: "btn-secondary hidden" });
  actions.append(submit, cancel);

  const fields = new Map(); // name -> { field, wrapper, input, error, hint }
  const picker = element("div"); // the right-hand side, used by an "icons" field
  let clearIconSearch = () => {};

  for (const field of config.fields) {
    const id = `${uid}-${field.name}`;
    const type = field.type || "text";
    const wrapper = element("div", { className: field.span || "" });

    const label = element(type === "icons" ? "span" : "label", {
      className: field.hideLabel ? "sr-only" : "label",
      text: field.label,
    });
    if (type !== "icons") label.htmlFor = id;
    if (field.optional) {
      label.append(" ", element("span", { className: "font-normal text-slate-400", text: "(optional)" }));
    }

    let input;
    if (type === "select") {
      input = element("select", { id, className: "input disabled:bg-slate-100 disabled:text-slate-500" });
      fillSelect(input, field.options || []);
    } else if (type === "textarea") {
      input = element("textarea", { id, className: "input", rows: field.rows || 3 });
    } else if (type === "icons") {
      input = element("div", { className: "flex flex-wrap gap-2" });
      input.innerHTML = field.options
        .map(
          (icon) => `
          <label class="cursor-pointer" title="${escapeHtml(icon)}" data-search="${escapeHtml(`${icon} ${field.keywords?.[icon] || ""}`.toLowerCase())}">
            <input type="radio" name="${id}" value="${escapeHtml(icon)}" class="peer sr-only" />
            <span class="flex size-9 items-center justify-center rounded-lg border border-slate-300 text-slate-500 peer-checked:border-blue-500 peer-checked:bg-blue-50 peer-checked:text-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300">
              <i class="bi bi-${escapeHtml(icon)}"></i>
            </span>
          </label>`
        )
        .join("");
    } else {
      input = element("input", { id, type, className: "input" });
    }

    for (const attribute of ["placeholder", "min", "max", "step", "minLength", "maxLength", "autocomplete"]) {
      if (field[attribute] !== undefined && type !== "icons" && type !== "select") {
        input.setAttribute(attribute.toLowerCase(), field[attribute]);
      }
    }
    if (field.hideLabel) input.setAttribute("aria-label", field.label);

    const error = element("p", { className: "field-error hidden", id: `${id}-error` });
    const hint = element("p", { className: "mt-1 hidden text-sm text-slate-500" });
    if (type === "icons") {
      input.className = "flex max-h-72 flex-wrap content-start gap-2 overflow-y-auto p-0.5";
      const search = element("input", { type: "search", className: "input mb-3", placeholder: "Search icons" });
      search.setAttribute("aria-label", "Search icons");
      const nothing = element("p", { className: "hidden text-sm text-slate-500", text: "No icons match." });
      const filter = () => {
        const term = search.value.trim().toLowerCase();
        let shown = 0;
        for (const choice of input.children) {
          const match = choice.dataset.search.includes(term);
          choice.classList.toggle("hidden", !match);
          if (match) shown += 1;
        }
        nothing.classList.toggle("hidden", shown > 0);
      };
      search.addEventListener("input", (e) => {
        e.stopPropagation(); // searching doesn't change the form's values
        filter();
      });
      search.addEventListener("keydown", (e) => {
        if (e.key === "Enter") e.preventDefault(); // Enter must not submit the form
      });
      clearIconSearch = () => {
        search.value = "";
        filter();
      };
      wrapper.append(label, search, input, nothing, hint, error);
      picker.append(wrapper);
    } else {
      const control = type === "password" ? addPasswordToggle(input) : input;
      wrapper.append(label, control, hint, error);
      grid.append(wrapper);
    }
    fields.set(field.name, { field, wrapper, input, error, hint });
  }

  if (picker.childElementCount) {
    const body = element("div", { className: "grid gap-6 md:grid-cols-2" });
    body.append(grid, picker);
    formError.classList.add("mt-4");
    actions.classList.add("mt-5");
    form.append(heading, body, formError, actions);
  } else {
    grid.append(formError, actions);
    form.append(heading, grid);
  }
  host.replaceChildren(form);
  form.querySelectorAll("select").forEach((select) => makeTypeable(select));

  function read({ field, input }) {
    if (field.type === "icons") return input.querySelector("input:checked")?.value || "";
    return field.type === "password" ? input.value : input.value.trim(); // spaces can be part of a password
  }

  function write({ field, input }, value) {
    const text = value === null || value === undefined ? "" : String(value);
    if (field.type === "icons") {
      input.querySelectorAll("input").forEach((radio) => (radio.checked = radio.value === text));
    } else {
      input.value = text;
      if (field.type === "password") setPasswordVisible(input, false);
    }
  }

  function defaultValue(field) {
    const value = typeof field.value === "function" ? field.value() : field.value;
    if (value !== undefined) return value;
    if (field.type === "select" || field.type === "icons") {
      return field.options?.length ? asOption(field.options[0]).value : "";
    }
    return "";
  }

  function values() {
    const result = {};
    for (const [name, entry] of fields) {
      const value = read(entry);
      result[name] = value === "" && entry.field.nullable ? null : value;
    }
    return result;
  }

  function setFieldError({ field, input, error }, message) {
    error.textContent = message;
    error.classList.toggle("hidden", !message);
    if (field.type !== "icons") {
      input.classList.toggle("border-red-500", Boolean(message));
      input.setAttribute("aria-invalid", String(Boolean(message)));
      if (message) input.setAttribute("aria-describedby", error.id);
      else input.removeAttribute("aria-describedby");
    }
  }

  function problemWith(entry, all) {
    const { field, input } = entry;
    const value = read(entry);
    if (input.validity?.badInput) return `Enter a valid ${field.type === "date" ? "date" : "number"}.`;
    if (field.required && value === "") {
      return field.requiredMessage || `Enter ${field.label.toLowerCase()}.`;
    }
    if (field.type === "number" && value !== "" && field.min !== undefined && Number(value) < field.min) {
      return field.minMessage || `${field.label} must be at least ${field.min}.`;
    }
    if (value !== "") {
      if (field.type === "email" && !EMAIL_FORMAT.test(value)) return "Enter a valid email address.";
      if (field.minLength && value.length < field.minLength) return `Use at least ${field.minLength} characters.`;
      if (field.type === "number") {
        // The server stores amounts as 12 digits, 2 of them decimals.
        if (!/^-?\d*(\.\d{0,2})?$/.test(value)) return "Use at most 2 decimal places.";
        if (Math.abs(Number(value)) > MAX_AMOUNT) return "That number is too large.";
      }
      if (field.type === "date" && input.validity.rangeOverflow) return "Pick an earlier date.";
      if (field.type === "date" && input.validity.rangeUnderflow) return "Pick a later date.";
    }
    return field.validate?.(value, all) || "";
  }

  // Puts each server complaint under its own input. False if there is none for a field that
  // can be seen, so the caller shows the message for the whole form instead.
  function showServerErrors(errors = {}) {
    let first = null;
    let unplaced = false;
    for (const [name, message] of Object.entries(errors)) {
      const entry = fields.get(name);
      if (!entry || entry.input.disabled || entry.wrapper.classList.contains("hidden")) {
        unplaced = true;
        continue;
      }
      setFieldError(entry, message);
      first ??= entry;
    }
    first?.input.focus();
    return Boolean(first) && !unplaced;
  }

  function validate() {
    const all = values();
    let firstInvalid = null;
    for (const entry of fields.values()) {
      const message = entry.input.disabled ? "" : problemWith(entry, all);
      setFieldError(entry, message);
      if (message && !firstInvalid) firstInvalid = entry;
    }
    firstInvalid?.input.focus();
    return !firstInvalid;
  }

  const api = {
    element: form,
    values,
    set(newValues) {
      for (const [name, value] of Object.entries(newValues)) {
        if (fields.has(name)) write(fields.get(name), value);
      }
    },
    reset() {
      for (const entry of fields.values()) {
        write(entry, defaultValue(entry.field));
        setFieldError(entry, "");
        if (entry.field.type !== "icons") entry.input.disabled = Boolean(entry.field.disabled);
      }
      clearIconSearch();
      api.setError("");
    },
    setError(message) {
      formError.textContent = message;
      formError.classList.toggle("hidden", !message);
    },
    setHint(name, text) {
      const { hint } = fields.get(name);
      hint.textContent = text;
      hint.classList.toggle("hidden", !text);
    },
    setOptions(name, options) {
      fillSelect(fields.get(name).input, options);
    },
    setDisabled(name, disabled) {
      fields.get(name).input.disabled = disabled;
    },
    // A hidden field is also disabled, so it isn't validated. Its value is still in values().
    setHidden(name, hidden) {
      const { wrapper, input } = fields.get(name);
      wrapper.classList.toggle("hidden", hidden);
      input.disabled = hidden;
    },
    // Change the wording, e.g. to switch between "add" and "edit".
    setMode({ title = "", submitLabel = "Save", submitIcon = "", cancelLabel = "" }) {
      heading.textContent = title;
      heading.classList.toggle("hidden", !title);
      submit.innerHTML = `${submitIcon ? `<i class="bi bi-${escapeHtml(submitIcon)} mr-1"></i>` : ""}${escapeHtml(submitLabel)}`;
      cancel.textContent = cancelLabel;
      cancel.classList.toggle("hidden", !cancelLabel);
    },
    focus(name = config.fields[0].name) {
      fields.get(name).input.focus();
    },
  };

  const changed = (e) => {
    for (const entry of fields.values()) {
      if (entry.wrapper.contains(e.target)) setFieldError(entry, "");
    }
    config.onChange?.(values(), api);
  };
  form.addEventListener("input", changed);
  form.addEventListener("change", (e) => {
    e.stopPropagation(); // a surrounding page's "change" handlers aren't meant for form fields
    changed(e);
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (submit.disabled) return;
    api.setError("");
    if (!validate()) return;
    submit.disabled = true;
    try {
      await config.onSubmit(values(), api);
    } catch (err) {
      // e.g. a server rule such as "Not enough left in budget to split"
      if (err.message !== "Unauthorized" && !showServerErrors(err.fields)) api.setError(err.message);
    } finally {
      submit.disabled = false;
    }
  });
  cancel.addEventListener("click", () => config.onCancel?.());

  api.setMode(config);
  api.reset();
  config.onChange?.(api.values(), api); // so hints are right before the first keystroke
  return api;
}
