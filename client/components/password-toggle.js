import { element } from "../core/dom.js";

/* ------------------------------------------------------------------ */
/* Password fields: an eye button that shows or hides what was typed   */
/* ------------------------------------------------------------------ */

export function setPasswordVisible(input, visible) {
  input.type = visible ? "text" : "password";
  const button = input.nextElementSibling;
  if (!button) return;
  const action = visible ? "Hide password" : "Show password";
  button.setAttribute("aria-label", action);
  button.title = action;
  button.firstElementChild.className = `bi bi-${visible ? "eye-slash" : "eye"}`;
}

// Puts the input in a box with the eye button inside its right edge, and returns the box.
export function addPasswordToggle(input) {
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
