/* ------------------------------------------------------------------ */
/* Reusable UI: dynamic form, pager, data table (on DataTables), page  */
/* header, and the CRUD page template that puts them together.         */
/* Nothing in here knows about budgets or transactions.                */
/* `escapeHtml()` comes from app.js.                                   */
/* ------------------------------------------------------------------ */

let componentCount = 0;
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_AMOUNT = 9999999999.99;

function element(tag, { className = "", text = "", ...properties } = {}) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  Object.assign(node, properties);
  return node;
}

// Options may be written as "Food" or as { value: "food", label: "Food" }.
const asOption = (o) => (typeof o === "object" ? o : { value: o, label: o });

function fillSelect(select, options) {
  const selected = select.value;
  select.replaceChildren(
    ...options.map(asOption).map((o) => new Option(o.label, String(o.value)))
  );
  if ([...select.options].some((o) => o.value === selected)) select.value = selected;
}

/* ------------------------------------------------------------------ */
/* Toasts: short success messages in the top right corner              */
/* ------------------------------------------------------------------ */

const TOAST_MS = 4000;
// In the page from the start: screen readers only announce changes to a region they already know.
const toastHost = element("div", {
  className: "pointer-events-none fixed right-4 top-16 z-50 flex max-w-[calc(100%-2rem)] flex-col items-end gap-2",
});
toastHost.setAttribute("role", "status");
document.body.append(toastHost);

function showSuccess(message) {
  const toast = element("div", {
    className: "flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 shadow-lg",
  });
  const icon = element("i", { className: "bi bi-check-circle-fill text-emerald-600" });
  icon.setAttribute("aria-hidden", "true");
  toast.append(icon, element("span", { text: message }));
  toastHost.append(toast);
  setTimeout(() => toast.remove(), TOAST_MS);
}

const clearToasts = () => toastHost.replaceChildren();

/* ------------------------------------------------------------------ */
/* Password fields: an eye button that shows or hides what was typed   */
/* ------------------------------------------------------------------ */

function setPasswordVisible(input, visible) {
  input.type = visible ? "text" : "password";
  const button = input.nextElementSibling;
  if (!button) return;
  const action = visible ? "Hide password" : "Show password";
  button.setAttribute("aria-label", action);
  button.title = action;
  button.firstElementChild.className = `bi bi-${visible ? "eye-slash" : "eye"}`;
}

// Puts the input in a box with the eye button inside its right edge, and returns the box.
function addPasswordToggle(input) {
  const box = element("div", { className: "relative" });
  const button = element("button", {
    type: "button",
    className: "absolute inset-y-0 right-0 flex items-center rounded-lg px-3 text-slate-400 hover:text-slate-600",
  });
  button.append(element("i"));
  button.addEventListener("click", () => setPasswordVisible(input, input.type === "password"));
  input.classList.add("pr-10"); // typed text stops short of the button
  if (input.parentNode) input.replaceWith(box);
  box.append(input, button);
  setPasswordVisible(input, false);
  return box;
}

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
function createDynamicForm(host, config) {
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

/* ------------------------------------------------------------------ */
/* Pager and paged list: for pages of tiles (tables use DataTables)    */
/* ------------------------------------------------------------------ */

// 1 … 4 5 6 … 12
function pageNumbers(page, pages) {
  const wanted = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  return wanted.flatMap((n, i) => {
    const gap = n - (wanted[i - 1] ?? 0);
    if (gap === 2) return [n - 1, n]; // a gap of one page: show it rather than "…"
    return gap > 2 ? ["…", n] : [n];
  });
}

const pageSizeOptions = (sizes) => sizes.map((n) => ({ value: n, label: `${n} per page` }));

// compact: draw nothing while everything fits on the smallest page.
function renderPager(host, { page, pages, total, page_size, pageSizes, compact, onPage, onPageSize }) {
  const focused = host.contains(document.activeElement) ? document.activeElement.dataset.pager : null;
  host.replaceChildren();
  if (!total || (compact && total <= pageSizes[0])) return;

  const from = (page - 1) * page_size + 1;
  const to = Math.min(total, page * page_size);
  const bar = element("div", { className: "mt-4 flex flex-wrap items-center justify-between gap-3 text-sm" });
  bar.append(element("p", { className: "text-slate-500", text: `Showing ${from}–${to} of ${total}` }));

  const size = element("select", { className: "input !w-auto" });
  size.setAttribute("aria-label", "Items per page");
  size.dataset.pager = "size";
  fillSelect(size, pageSizeOptions(pageSizes));
  size.value = String(page_size);
  size.addEventListener("change", () => onPageSize(Number(size.value)));

  const nav = element("nav", { className: "flex items-center gap-1" });
  nav.setAttribute("aria-label", "Pagination");
  const button = (key, label, target, { active = false, disabled = false, html = "" } = {}) => {
    const node = element("button", {
      type: "button",
      className: `min-w-9 rounded-lg border px-2 py-1.5 transition disabled:cursor-default disabled:opacity-40 ${
        active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-600 enabled:hover:bg-slate-100"
      }`,
      disabled,
    });
    if (html) node.innerHTML = html;
    else node.textContent = label;
    node.setAttribute("aria-label", label);
    if (active) node.setAttribute("aria-current", "page");
    node.dataset.pager = key;
    node.addEventListener("click", () => onPage(target));
    return node;
  };

  nav.append(button("prev", "Previous page", page - 1, { disabled: page <= 1, html: '<i class="bi bi-chevron-left"></i>' }));
  for (const n of pageNumbers(page, pages)) {
    nav.append(
      n === "…"
        ? element("span", { className: "px-1 text-slate-400", text: n })
        : button(String(n), String(n), n, { active: n === page })
    );
  }
  nav.append(button("next", "Next page", page + 1, { disabled: page >= pages, html: '<i class="bi bi-chevron-right"></i>' }));

  const right = element("div", { className: "flex flex-wrap items-center gap-3" });
  right.append(size, nav);
  bar.append(right);
  host.append(bar);
  makeTypeable(size, { inputClass: "input pr-8", wrapperClass: "relative w-36" });
  if (focused) host.querySelector(`[data-pager="${focused}"]:enabled`)?.focus();
}

// Keeps the page position, fetches that page, draws it and the pager.
function createPagedList({ fetchPage, render, pagerHost, pageSizes = [10, 25, 50], compact = false, onError }) {
  const initialQuery = () => ({ page: 1, page_size: pageSizes[0] });
  let query = initialQuery();
  let requestId = 0; // so a slow, older response can't overwrite a newer one

  async function load() {
    const id = ++requestId;
    try {
      const result = await fetchPage({ ...query });
      if (id !== requestId) return;
      query.page = result.page; // the server clamps a page past the end
      onError?.("");
      render(result);
      renderPager(pagerHost, {
        ...result,
        pageSizes,
        compact,
        onPage: (page) => {
          query.page = page;
          load();
        },
        onPageSize: (size) => {
          query = { page: 1, page_size: size };
          load();
        },
      });
    } catch (err) {
      if (id === requestId && err.message !== "Unauthorized") onError?.(err.message);
    }
  }

  return {
    load,
    reset() {
      requestId += 1; // ignore anything still in flight
      query = initialQuery();
      pagerHost.replaceChildren();
    },
  };
}

// Rows already loaded, put in order by one field. Rows without a value go last either way.
function sortedRows(rows, key, direction) {
  const sign = direction === "desc" ? -1 : 1;
  const blank = (v) => v === null || v === undefined || v === "";
  return [...rows].sort((a, b) => {
    const [x, y] = [a[key], b[key]];
    if (blank(x) || blank(y)) return blank(x) - blank(y);
    return sign * (key === "amount" ? Number(x) - Number(y) : String(x).localeCompare(String(y)));
  });
}

// The same page shape the API returns, cut from an array that is already loaded.
function pageOfArray(items, { page, page_size }) {
  const pages = Math.max(1, Math.ceil(items.length / page_size));
  const current = Math.min(page, pages);
  const start = (current - 1) * page_size;
  return { items: items.slice(start, start + page_size), total: items.length, page: current, page_size, pages };
}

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
function createCombobox({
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

function makeTypeable(select, { inputClass = "input pr-8 disabled:bg-slate-100 disabled:text-slate-500", wrapperClass = "relative min-w-0 w-full" } = {}) {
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

/* ------------------------------------------------------------------ */
/* Data table: the DataTables library, fed one page at a time          */
/* ------------------------------------------------------------------ */

// True when a search or filter is narrowing the list (decides which "empty" message to show).
const isFiltered = (query) =>
  Object.entries(query).some(
    ([key, value]) => value && !["page", "page_size", "sort_by", "sort_dir", "tz_offset_minutes"].includes(key)
  );

const LAST_PAGE = 1_000_000; // the server answers with the real last page
const PAGE_SIZES = [1, 2, 3, 4, 5, 6, 7, 8, 10, 25, 50, 100]; // "entries per page" on every table

/*
 * createDataTable(host, {
 *   fetchPage(query),         // -> { items, total, page }
 *   controls,                 // [{ name, type: "search" | "select", label, options }]
 *   pageSize,                 // rows it opens with; 10 unless given
 *   onError,
 *   columns: [{ label, sortKey, align: "right", render(row) -> HTML }],
 *   actions: [{ name, label, icon, needs, visible(row), onClick(row, button) }],  // label/icon may be functions
 *   emptyText, filteredEmptyText,
 * })
 * A cell may hold its own button: <button data-action="name" data-id="${row.id}">.
 *
 * DataTables draws the table, search box, "per page" menu, sorting and pager (styled in
 * index.html); the server does the actual paging. Nothing is built or fetched until load().
 */
function createDataTable(host, config) {
  const columns = config.columns;
  const actions = config.actions || [];
  const rowActions = actions.filter((a) => !a.hidden); // hidden ones are drawn inside cells
  const pageSize = config.pageSize || 10;
  const controls = config.controls || [];
  const search = controls.find((c) => c.type === "search");
  const filterControls = controls.filter((c) => c.type === "select");
  const options = new Map(filterControls.map((c) => [c.name, c.options]));

  let table = null; // the DataTables instance
  const comboboxes = new Map(); // the filter dropdowns of the table on screen, by name
  let filters = {}; // chosen values of the filter dropdowns
  let dateFrom = ""; // "yyyy-mm-dd": only rows dated on or after it
  let direction = null; // "asc" | "desc" once the order button is used
  let dateInput = null;
  let orderButton = null;
  let rows = [];
  let before = 0; // rows on earlier pages, so the numbering carries on
  let query = {}; // what was last asked of the server
  let failed = false;
  let jumpTo = null; // a page to ask for instead of the one DataTables is on
  let generation = 0; // answers meant for a destroyed table are ignored

  const resolve = (value, row) => (typeof value === "function" ? value(row) : value);

  function actionButtons(row) {
    return rowActions
      .filter((a) => (a.visible ? a.visible(row) : true))
      .map((a) => {
        const label = escapeHtml(resolve(a.label, row));
        const needs = a.needs ? ` data-needs="${a.needs}"` : "";
        return `<button type="button" class="btn-icon ml-1"${needs} data-action="${a.name}" data-id="${row.id}" aria-label="${label}" title="${label}"><i class="bi bi-${resolve(a.icon, row)}"></i></button>`;
      })
      .join("");
  }

  function tableColumns() {
    const result = columns.map((column) => ({
      title: escapeHtml(column.label),
      data: null,
      orderable: Boolean(column.sortKey),
      orderSequence: ["asc", "desc"], // a heading switches between the two
      className: column.align === "right" ? "cell-end" : "",
      render: (_data, _type, row) => column.render(row),
    }));
    // Every table counts its rows 1, 2, 3… across pages.
    result.unshift({
      title: "#",
      data: null,
      orderable: false,
      className: "cell-number",
      render: (_data, _type, row) => before + rows.indexOf(row) + 1,
    });
    if (rowActions.length) {
      result.push({
        title: '<span class="sr-only">Actions</span>',
        data: null,
        orderable: false,
        className: "cell-actions",
        render: (_data, _type, row) => actionButtons(row),
      });
    }
    return result;
  }

  function filterBox(control) {
    const box = createCombobox({
      label: control.label,
      options: options.get(control.name),
      value: filters[control.name] ?? "",
      onChange: (value) => {
        filters[control.name] = value;
        table.draw(); // back to the first page
      },
    });
    comboboxes.set(control.name, box);
    return box.element;
  }

  const usualDirection = config.defaultDir || "asc"; // how the server orders it unasked

  function showDirection(dir) {
    const [icon, label] = dir === "desc" ? ["sort-down", "Descending"] : ["sort-up-alt", "Ascending"];
    orderButton.innerHTML = `<i class="bi bi-${icon}" aria-hidden="true"></i><span>${label}</span>`;
    orderButton.setAttribute("aria-label", `Order: ${label.toLowerCase()}. Click to reverse.`);
  }

  function startDateBox() {
    const wrapper = element("label", { className: "flex items-center gap-2" });
    const text = element("span");
    text.textContent = "Start date:";
    dateInput = element("input", { type: "date", className: "table-control px-3" });
    dateInput.value = dateFrom;
    dateInput.addEventListener("change", () => {
      if (dateInput.value && dateInput.value < "1900") return; // the year is still being typed
      dateFrom = dateInput.value;
      table.draw();
    });
    wrapper.append(text, dateInput);
    return wrapper;
  }

  function orderToggle() {
    orderButton = element("button", { type: "button", className: "table-control flex cursor-pointer items-center gap-2 px-3 hover:bg-slate-100" });
    showDirection(direction || usualDirection);
    orderButton.addEventListener("click", () => {
      direction = (query.sort_dir || usualDirection) === "asc" ? "desc" : "asc";
      // A sorted heading is reversed with it.
      if (query.sort_by) table.order([[columns.findIndex((c) => c.sortKey === query.sort_by) + 1, direction]]);
      table.draw();
    });
    return orderButton;
  }

  // DataTables asks for a page; translate the request for our API and hand the answer back.
  function fetchRows(request, done) {
    const mine = generation;
    const shownPage = Math.floor(request.start / request.length) + 1;
    const order = request.order[0];
    const column = order?.dir ? columns[order.column - 1] : null; // 0 is the "#" column
    const asked = {
      page: jumpTo ?? shownPage,
      page_size: request.length,
      search: request.search?.value.trim() || "",
      sort_by: column?.sortKey || null,
      sort_dir: column ? order.dir : direction,
      date_from: dateFrom || null,
      tz_offset_minutes: dateFrom ? -new Date().getTimezoneOffset() : null,
      ...filters,
    };
    showDirection(asked.sort_dir || usualDirection);
    jumpTo = null;
    query = asked;
    const outdated = () => mine !== generation || asked !== query;
    const answer = (items, total) =>
      done({ draw: request.draw, recordsTotal: total, recordsFiltered: total, data: items });

    config
      .fetchPage(asked)
      .then((result) => {
        if (outdated()) return;
        failed = false;
        rows = result.items;
        before = (result.page - 1) * asked.page_size;
        config.onError?.("");
        answer(result.items, result.total);
        // The server clamps a page past the end; bring the pager in line with it.
        if (result.page !== shownPage) {
          setTimeout(() => mine === generation && table.page(result.page - 1).draw(false));
        }
      })
      .catch((err) => {
        if (outdated() || err.message === "Unauthorized") return;
        failed = true;
        rows = [];
        answer([], 0);
        config.onError?.(err.message);
      });
  }

  function afterDraw() {
    const empty = host.querySelector("td.dt-empty");
    if (empty) {
      empty.textContent = failed
        ? "Couldn't load this list."
        : isFiltered(query)
          ? config.filteredEmptyText || "Nothing matches your search."
          : config.emptyText || "Nothing here yet.";
    }
    host.classList.toggle("table-empty", Boolean(empty)); // hides the pager
  }

  function build(position) {
    if (!window.DataTable) {
      host.textContent = "Couldn't load the table library. Check your connection and reload.";
      return;
    }
    const node = element("table");
    host.replaceChildren(node);
    const size = position?.page_size || pageSize;
    table = new window.DataTable(node, {
      serverSide: true,
      ajax: fetchRows,
      columns: tableColumns(),
      order: [], // the server's default order until a heading is clicked
      orderMulti: false,
      autoWidth: false,
      searching: Boolean(search),
      searchDelay: 300,
      pageLength: size,
      displayStart: position ? (position.page - 1) * size : 0,
      lengthMenu: PAGE_SIZES,
      drawCallback: afterDraw,
      // The search box (and any filters) on the left, "entries per page" on the right.
      layout: {
        topStart: [...(search ? ["search"] : []), ...filterControls.map(filterBox), startDateBox(), orderToggle()],
        topEnd: "pageLength",
        bottomStart: "info",
        bottomEnd: { paging: { firstLast: false } },
      },
      language: {
        search: "Search:",
        lengthMenu: "_MENU_ entries per page",
        info: "Showing _START_–_END_ of _TOTAL_",
        infoEmpty: "",
        infoFiltered: "",
        loadingRecords: "Loading…",
        paginate: {
          previous: '<i class="bi bi-chevron-left"></i>',
          next: '<i class="bi bi-chevron-right"></i>',
        },
        aria: { paginate: { previous: "Previous page", next: "Next page" } },
      },
    });
    host.querySelector(".dt-search input")?.setAttribute("aria-label", search.label);
    const length = host.querySelector(".dt-length select");
    if (length) makeTypeable(length, { inputClass: "table-control w-20 pl-3 pr-8", wrapperClass: "relative" });
  }

  function showFilterValues() {
    if (dateInput) dateInput.value = dateFrom;
    for (const [name, box] of comboboxes) box.value = filters[name] ?? "";
  }

  host.addEventListener("click", (e) => {
    const button = e.target.closest("[data-action]");
    if (!button || !host.contains(button)) return;
    const row = rows.find((r) => r.id === Number(button.dataset.id));
    if (row) actions.find((a) => a.name === button.dataset.action)?.onClick(row, button);
  });

  return {
    // Fetch the current page again (building the table the first time).
    load() {
      if (table) table.ajax.reload(null, false);
      else build();
    },
    // Restore a position, e.g. { page: 2, page_size: 10 }.
    goTo(position) {
      if (!table) return build(position);
      table.page.len(position.page_size);
      table.page(position.page - 1).draw(false);
    },
    firstPage() {
      if (table) table.page(0).draw(false);
      else build();
    },
    // Drop search, filters and sort and show the end of the list (where a new item lands).
    showLast() {
      filters = {};
      dateFrom = "";
      direction = null;
      jumpTo = LAST_PAGE;
      if (!table) return build();
      showFilterValues();
      table.search("");
      table.order([]);
      table.draw();
    },
    // Change filter values: results start again from the first page.
    setQuery(changes) {
      Object.assign(filters, changes);
      if (!table) return build();
      showFilterValues();
      table.draw();
    },
    query: () => ({ ...filters }),
    // Everything last asked of the server: page, search, sort and filters.
    lastQuery: () => ({ ...query }),
    setOptions(name, list) {
      options.set(name, list);
      comboboxes.get(name)?.setOptions(list);
    },
    // Remove the table entirely; the next load() starts clean.
    reset() {
      generation += 1;
      table?.destroy();
      table = null;
      comboboxes.clear();
      filters = {};
      dateFrom = "";
      direction = null;
      rows = [];
      query = {};
      jumpTo = null;
      host.replaceChildren();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Read-only table: a page header and a data table, with no add/edit   */
/* ------------------------------------------------------------------ */

/*
 * createReadOnlyTable(host, {
 *   title, description,
 *   fetchPage(query),         // -> { items, total, page }
 *   columns, controls, pageSize, emptyText, filteredEmptyText,    // as for createDataTable
 *   softDelete: { remove(id), restore(id), confirm(row), visible(row) },   // optional
 *   onPrint(query),           // optional: adds "Print PDF"; gets the table's search and sort
 * })
 * Rows can be searched, sorted and paged, but never added or edited. The only change possible,
 * and only when `softDelete` is given, is a soft delete: rows with `is_active` false are already
 * deleted and get a restore button instead (when `restore` is given).
 */
function createReadOnlyTable(host, { title, description, softDelete, onPrint, ...tableConfig }) {
  const { header, body } = createPage(host, { title, description });
  body.innerHTML = `
    <p data-part="error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
    <div data-part="table"></div>`;
  const part = (name) => host.querySelector(`[data-part="${name}"]`);

  function showError(message) {
    part("error").textContent = message;
    part("error").classList.toggle("hidden", !message);
  }

  async function remove(row, button) {
    if (!confirm(softDelete.confirm(row))) return;
    button.disabled = true;
    showError("");
    try {
      await softDelete.remove(row.id);
      table.load();
    } catch (err) {
      button.disabled = false;
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  async function restore(row, button) {
    button.disabled = true;
    showError("");
    try {
      await softDelete.restore(row.id);
      table.load();
    } catch (err) {
      button.disabled = false;
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  const table = createDataTable(part("table"), {
    ...tableConfig,
    onError: showError,
    actions: softDelete
      ? [
          {
            name: "delete",
            label: "Delete",
            icon: "trash",
            visible: (row) => row.is_active && (softDelete.visible?.(row) ?? true),
            onClick: remove,
          },
          ...(softDelete.restore
            ? [
                {
                  name: "restore",
                  label: "Restore",
                  icon: "arrow-counterclockwise",
                  visible: (row) => !row.is_active,
                  onClick: restore,
                },
              ]
            : []),
        ]
      : [],
  });
  if (onPrint) {
    const button = header.addButton({
      label: "Print PDF",
      icon: "printer",
      className: "btn-export",
      onClick: async () => {
        button.disabled = true; // one file per click
        showError("");
        try {
          await onPrint(table.lastQuery());
        } catch (err) {
          if (err.message !== "Unauthorized") showError(err.message);
        } finally {
          button.disabled = false;
        }
      },
    });
  }

  return {
    load: () => table.load(),
    reset() {
      showError("");
      table.reset();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Stat card: a label and a big value, with an icon tile beside them   */
/* ------------------------------------------------------------------ */

const STAT_TONES = {
  blue: { tile: "bg-blue-50 text-blue-600", value: "" },
  green: { tile: "bg-emerald-50 text-emerald-600", value: "text-emerald-600" },
  red: { tile: "bg-red-50 text-red-600", value: "text-red-600" },
};

/*
 * createStatCard(parent, { label, icon, tone })   // tone: blue | green | red
 * Adds the card to `parent` and returns { element, set(text, { alert }) }.
 * `icon` is a Bootstrap Icons name without "bi-". `alert: true` shows the value in red.
 */
function createStatCard(parent, { label, icon, tone = "blue" }) {
  const colors = STAT_TONES[tone];
  const card = element("div", { className: "panel flex items-center gap-4" });
  // Icon tile on the left, label and value stacked beside it.
  const text = element("div", { className: "min-w-0" });
  const tile = element("span", {
    className: `flex size-10 shrink-0 items-center justify-center rounded-xl ${colors.tile}`,
  });
  tile.innerHTML = `<i class="bi bi-${escapeHtml(icon)} text-xl"></i>`;
  const value = element("h3", { className: `truncate text-2xl font-semibold ${colors.value}` });
  text.append(element("p", { className: "text-sm text-slate-500", text: label }), value);
  card.append(tile, text);
  parent.append(card);

  return {
    element: card,
    set(display, { alert = false } = {}) {
      value.textContent = display;
      value.classList.toggle("text-red-600", alert || tone === "red");
    },
  };
}

/* ------------------------------------------------------------------ */
/* Page header: title and subheader on the left, buttons on the right  */
/* ------------------------------------------------------------------ */

function createPageHeader(host, { title, description }) {
  const text = element("div", { className: "min-w-0 flex-[1_1_16rem]" });
  text.append(element("h2", { className: "text-2xl font-semibold", text: title }));
  if (description) {
    // 1.075rem is Tailwind's "small" size (0.875rem) plus 0.2rem.
    text.append(element("p", { className: "mt-2 text-[1.075rem] text-slate-500", text: description }));
  }
  const actions = element("div", { className: "flex flex-wrap justify-end gap-2" });
  const header = element("header", { className: "mb-5 flex flex-wrap items-start justify-between gap-3" });
  header.append(text, actions);
  host.replaceChildren(header);

  return {
    addButton({ label, icon, className = "btn-primary", onClick }) {
      const button = element("button", { type: "button", className });
      button.innerHTML = `<i class="bi bi-${escapeHtml(icon)} mr-1"></i>${escapeHtml(label)}`;
      button.addEventListener("click", onClick);
      actions.append(button);
      return button;
    },
    // One button that opens a list of actions: items are { label, icon, onClick }.
    addMenu({ label, icon, items }) {
      const menu = element("details", { className: "menu relative" });
      const toggle = element("summary", { className: "btn-export" });
      toggle.innerHTML = `<i class="bi bi-${escapeHtml(icon)} mr-1"></i>${escapeHtml(label)}<i class="bi bi-chevron-down ml-2 text-xs"></i>`;
      const list = element("div", { className: "menu-list" });
      for (const item of items) {
        const button = element("button", { type: "button", className: "menu-item" });
        button.innerHTML = `<i class="bi bi-${escapeHtml(item.icon)}"></i>${escapeHtml(item.label)}`;
        button.addEventListener("click", () => {
          menu.open = false;
          item.onClick();
        });
        list.append(button);
      }
      menu.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !menu.open) return;
        menu.open = false;
        toggle.focus();
      });
      menu.append(toggle, list);
      actions.append(menu);
      return menu;
    },
  };
}

// A click anywhere else closes an open menu.
document.addEventListener("click", (e) => {
  for (const menu of document.querySelectorAll("details.menu[open]")) {
    if (!menu.contains(e.target)) menu.open = false;
  }
});

/* ------------------------------------------------------------------ */
/* Breadcrumbs: Home / sidebar group / page, read from the sidebar     */
/* ------------------------------------------------------------------ */

function createBreadcrumbs(view, title) {
  const list = element("ol", { className: "flex flex-wrap items-center gap-2 text-sm text-slate-500" });
  const add = (node) => {
    const item = element("li", { className: "flex items-center gap-2" });
    if (list.childElementCount) {
      const divider = element("i", { className: "bi bi-chevron-right text-xs text-slate-400" });
      divider.setAttribute("aria-hidden", "true");
      item.append(divider);
    }
    item.append(node);
    list.append(item);
    return item;
  };

  // The dashboard is home; the link goes away for someone who may not open it.
  const home = element("button", { type: "button", className: "hover:text-blue-600 hover:underline", text: "Home" });
  home.addEventListener("click", () => showView("dashboard")); // showView() comes from app.js
  add(home).dataset.needs = "dashboard:view";

  // The group is the heading above this page's button in the sidebar.
  let node = document.querySelector(`#sidebar [data-view="${view}"]`)?.previousElementSibling;
  while (node && !node.classList.contains("nav-label")) node = node.previousElementSibling;
  if (node) add(element("span", { text: node.textContent.trim() }));

  const current = element("span", { className: "font-medium text-slate-700", text: title });
  current.setAttribute("aria-current", "page");
  add(current);

  const nav = element("nav", { className: "mb-8 pt-8" });
  nav.setAttribute("aria-label", "Breadcrumb");
  nav.append(list);
  return nav;
}

/* ------------------------------------------------------------------ */
/* Nav tabs: switch between pages that belong together                 */
/* ------------------------------------------------------------------ */

// tabs: [{ view, label, icon }], each a page in the sidebar; `current` is the one being drawn.
function createNavTabs(tabs, current) {
  const nav = element("nav", { className: "mb-4 flex flex-wrap gap-1 border-b border-slate-200" });
  nav.setAttribute("aria-label", "Sections");
  for (const { view, label, icon } of tabs) {
    const active = view === current;
    const tab = element("button", {
      type: "button",
      className: `-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${
        active ? "border-blue-600 text-blue-600" : "border-transparent text-slate-500 hover:text-slate-800"
      }`,
    });
    tab.innerHTML = `<i class="bi bi-${escapeHtml(icon)}"></i>${escapeHtml(label)}`;
    tab.dataset.needs = `${view}:view`; // hidden from someone who may not open that page
    if (active) tab.setAttribute("aria-current", "page");
    else tab.addEventListener("click", () => showView(view));
    nav.append(tab);
  }
  return nav;
}

/* ------------------------------------------------------------------ */
/* Page layout: breadcrumbs, the page header, then a card of content   */
/* ------------------------------------------------------------------ */

/*
 * createPage(host, { title, description, tabs })   // tabs: optional, see createNavTabs()
 * Fills `host` (in a "view-..." section) with a page: breadcrumbs, the title, subheader and
 * buttons, then the card.
 * Returns { header, body, panel }: add buttons with header.addButton(), put the content in
 * `body` (the card, also `panel`), and anything else that belongs above the card before `panel`.
 */
function createPage(host, { title, description, tabs }) {
  const page = element("div", { className: "page page-layout" });
  const top = element("div");
  const panel = element("section", { className: "panel" });
  const body = element("div");
  panel.append(body);
  const view = host.closest('[id^="view-"]')?.id.slice("view-".length);
  page.append(createBreadcrumbs(view, title), top);
  if (tabs) page.append(createNavTabs(tabs, view));
  page.append(panel);
  host.replaceChildren(page);
  return { header: createPageHeader(top, { title, description }), body, panel };
}

/* ------------------------------------------------------------------ */
/* CRUD page template                                                  */
/* ------------------------------------------------------------------ */

/*
 * One layout for every list page: the page header (with the "New …" button) above a card holding
 * the data table and its pager. The add/edit form opens in a modal.
 *
 * createCrudPage(host, {
 *   title, description, addLabel,
 *   service,                  // { page(query), create(data), update(id, data), remove(id) }
 *   table: { columns, controls, pageSize, emptyText, filteredEmptyText },
 *   form(row),                // may be async; row is null for "new". Returns dynamic-form
 *                             // config plus an optional toPayload(values)
 *   confirmDelete(row),       // the question to ask before deleting
 *   actions,                  // extra row actions; onClick(row, page, button)
 *   headerActions,            // [{ label, icon, className, needs, onClick(page) }]
 *   permission,               // the page's key: add, edit and delete then need its permissions
 *   editable(row), deletable(row),
 *   showNew: "first" | "last",// jump to where a created item appears (default: stay)
 *   onSaved(saved, row, page),// after a create (row is null) or an update
 *   onChanged(),              // after anything is created, updated or deleted
 * })
 */
function createCrudPage(host, config) {
  const { header, body } = createPage(host, config);
  body.innerHTML = `
    <p data-part="error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
    <p data-part="info" class="mb-4 hidden rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status"></p>
    <dialog data-part="form" class="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl bg-white p-6 text-slate-800 shadow-xl backdrop:bg-slate-900/40"></dialog>
    <div data-part="table"></div>`;
  const part = (name) => host.querySelector(`[data-part="${name}"]`);

  let editingId = null;
  let formRequest = 0; // so a slow form() can't open over a newer one

  function showMessage(name, message) {
    part(name).textContent = message;
    part(name).classList.toggle("hidden", !message);
  }
  const showError = (message) => showMessage("error", message);
  const showInfo = (message) => showMessage("info", message);

  function closeForm() {
    formRequest += 1;
    editingId = null;
    part("form").replaceChildren();
    if (part("form").open) part("form").close();
  }

  function openModal(wide) {
    const dialog = part("form");
    dialog.classList.toggle("max-w-4xl", wide);
    dialog.classList.toggle("max-w-2xl", !wide);
    if (!dialog.open) dialog.showModal();
  }
  // Escape closes the modal; drop the form with it. (The event arrives late, so it is ignored
  // if another form has been opened meanwhile.)
  part("form").addEventListener("close", () => {
    if (!part("form").open && part("form").childElementCount) closeForm();
  });

  const needs = (action) => (config.permission ? `${config.permission}:${action}` : undefined);

  // Put something that isn't a dynamic form (e.g. a grid of checkboxes) in the form area.
  function showPanel(node) {
    closeForm();
    showError("");
    showInfo("");
    part("form").append(node);
    openModal(false);
  }

  // Show any dynamic form in the modal (the add/edit form, or a page-specific one).
  function showForm(formConfig) {
    const hasIcons = formConfig.fields.some((f) => f.type === "icons");
    const form = createDynamicForm(part("form"), {
      cancelLabel: "Cancel",
      onCancel: closeForm,
      ...formConfig,
      // Beside the icons the inputs stack; otherwise they pair up.
      layout: hasIcons ? "grid content-start gap-4" : "grid gap-4 sm:grid-cols-2",
    });
    openModal(hasIcons);
    form.focus(formConfig.fields.find((f) => !f.disabled && f.type !== "icons")?.name);
    return form;
  }

  async function openForm(row = null) {
    closeForm();
    const request = formRequest;
    showError("");
    showInfo("");
    try {
      const formConfig = await config.form(row);
      if (request !== formRequest) return;
      editingId = row ? row.id : null;
      showForm({
        ...formConfig,
        onSubmit: async (values) => {
          const data = formConfig.toPayload ? formConfig.toPayload(values) : values;
          const saved = row
            ? await config.service.update(row.id, data)
            : await config.service.create(data);
          closeForm();
          if (!row && config.showNew === "first") table.firstPage();
          else if (!row && config.showNew === "last") table.showLast();
          else table.load();
          config.onSaved?.(saved, row, page);
          config.onChanged?.();
        },
      });
    } catch (err) {
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  // Run something a button asked for, showing any failure above the table.
  async function run(task) {
    showError("");
    try {
      await task();
    } catch (err) {
      if (err.message !== "Unauthorized") showError(err.message);
    }
  }

  async function remove(row) {
    if (config.confirmDelete && !confirm(config.confirmDelete(row))) return;
    await run(async () => {
      await config.service.remove(row.id);
      if (editingId === row.id) closeForm();
      showInfo("");
      table.load();
      config.onChanged?.();
    });
  }

  const table = createDataTable(part("table"), {
    ...config.table,
    fetchPage: config.service.page,
    onError: showError,
    actions: [
      ...(config.actions || []).map((a) => ({
        ...a,
        onClick: (row, button) => run(() => a.onClick(row, page, button)),
      })),
      { name: "edit", label: "Edit", icon: "pencil", needs: needs("edit"), visible: config.editable, onClick: openForm },
      { name: "delete", label: "Delete", icon: "trash", needs: needs("delete"), visible: config.deletable, onClick: remove },
    ],
  });

  // An action with `items` is a dropdown of them.
  const onThisPage = (action) => ({ ...action, onClick: () => run(() => action.onClick(page)) });
  for (const action of config.headerActions || []) {
    const button = action.items
      ? header.addMenu({ ...action, items: action.items.map(onThisPage) })
      : header.addButton(onThisPage(action));
    if (action.needs) button.dataset.needs = action.needs;
  }
  const addButton = header.addButton({ label: config.addLabel, icon: "plus-lg", onClick: () => openForm() });
  if (config.permission) addButton.dataset.needs = needs("create");

  const page = {
    table,
    load: () => table.load(),
    openForm,
    showForm,
    showPanel,
    closeForm,
    showError,
    showInfo,
    remove,
    reset() {
      closeForm();
      showError("");
      showInfo("");
      table.reset();
    },
  };
  return page;
}
