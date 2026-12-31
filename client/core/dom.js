// Small DOM and formatting helpers. Imports nothing, so anything may use them.

export const $ = (id) => document.getElementById(id);

export const money = (n) =>
  Number(n).toLocaleString("en-PH", { style: "currency", currency: "PHP" });

export function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

export function element(tag, { className = "", text = "", ...properties } = {}) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  Object.assign(node, properties);
  return node;
}

// Options may be written as "Food" or as { value: "food", label: "Food" }.
export const asOption = (o) => (typeof o === "object" ? o : { value: o, label: o });

export function fillSelect(select, options) {
  const selected = select.value;
  select.replaceChildren(
    ...options.map(asOption).map((o) => new Option(o.label, String(o.value)))
  );
  if ([...select.options].some((o) => o.value === selected)) select.value = selected;
}



export function saveFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
