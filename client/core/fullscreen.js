import { $ } from "./dom.js";

// The top bar's full screen button.

const button = $("fullscreen-toggle");

function showButton() {
  const on = Boolean(document.fullscreenElement);
  const label = on ? "Exit full screen" : "Full screen";
  button.innerHTML = `<i class="bi bi-${on ? "fullscreen-exit" : "arrows-fullscreen"}" aria-hidden="true"></i>`;
  button.setAttribute("aria-label", label);
  button.title = label;
}

// Some browsers (iPhone Safari) can't put a page in full screen: no button there.
if (!document.fullscreenEnabled) button.hidden = true;

button.addEventListener("click", () => {
  const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  change.catch(() => {}); // refused by the browser: stay as we are
});
document.addEventListener("fullscreenchange", showButton); // also fires when Escape leaves it

showButton();
