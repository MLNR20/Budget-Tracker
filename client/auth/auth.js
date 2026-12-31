import { api, clearCache, http, refreshSession } from "../api/http.js";
import { Services } from "../api/services.js";
import { trackSignUp } from "./google.js";
import { addPasswordToggle, setPasswordVisible } from "../components/password-toggle.js";
import { clearToasts } from "../components/toasts.js";
import { $ } from "../core/dom.js";
import {
  SIDEBAR_KEY,
  VIEW_KEY,
  isPhone,
  setSidebarCollapsed,
  showView,
} from "../core/navigation.js";
import { NO_ACCESS, applyAccess } from "../core/permissions.js";
import { session } from "../core/session.js";
import { runBeforeEnter, runEnter, runSignOut } from "../core/views.js";

/* ------------------------------------------------------------------ */
/* Login / register                                                    */
/* ------------------------------------------------------------------ */

let authMode = "login"; // "login" | "register" | "forgot" | "reset"
let resetToken = null; // from the emailed link (#reset-password=...), only ever kept in memory

const AUTH_HEADINGS = {
  register: ["Create account", "Sign up to start tracking your budget."],
  forgot: ["Forgot your password?", "Enter your email and we'll send you a link to reset it."],
  reset: ["Choose a new password", "Pick a new password for your account."],
};
// Log in and sign up share one form; the password screens each have their own.
const AUTH_FORMS = { login: "auth-form", register: "auth-form", forgot: "forgot-form", reset: "reset-form" };

function setAuthMode(mode) {
  authMode = mode;
  const login = mode === "login";
  const register = mode === "register";
  const signing = login || register; // the screens with the shared form

  $("auth-extras").classList.toggle("hidden", !signing);
  $("to-register").classList.toggle("hidden", !login);
  $("to-login").classList.toggle("hidden", !register);
  $("google-label").textContent = register ? "Sign up with Google" : "Sign in with Google";
  $("auth-heading").classList.toggle("hidden", login);
  if (!login) {
    [$("auth-heading-title").textContent, $("auth-heading-text").textContent] = AUTH_HEADINGS[mode];
  }

  for (const id of new Set(Object.values(AUTH_FORMS))) {
    $(id).classList.toggle("hidden", id !== AUTH_FORMS[mode]);
  }
  $(AUTH_FORMS[mode]).querySelector('[type="submit"]').before($("auth-error"), $("auth-info"));

  $("register-fields").classList.toggle("hidden", !register);
  $("register-fields").classList.toggle("grid", register);
  $("forgot-link").classList.toggle("hidden", !login);
  $("password-hint").classList.toggle("hidden", !register);
  $("auth-submit").textContent = register ? "Create account" : "Log in";
  $("password").autocomplete = login ? "current-password" : "new-password";

  showAuthError("");
  showAuthInfo("");
}

export function showAuthError(message) {
  $("auth-error").textContent = message;
  $("auth-error").classList.toggle("hidden", !message);
}

export function showAuthInfo(message) {
  $("auth-info").textContent = message;
  $("auth-info").classList.toggle("hidden", !message);
}

function showAuthScreen(message = "") {
  $("app-view").classList.add("hidden");
  $("auth-view").classList.remove("hidden");
  clearPasswordFields();
  showAuthError(message);
}

function clearPasswordFields() {
  for (const id of ["password", "new-password", "confirm-password", "reset-code"]) {
    $(id).value = "";
    setPasswordVisible($(id), false);
  }
}

// Drop "#reset-password=..." from the address bar so the token doesn't linger in the URL/history.
function clearResetFromUrl() {
  history.replaceState(null, "", location.pathname + location.search);
}

// notifyServer: also revoke the refresh token server-side (skipped when the server already
// rejected it). The access token can't be revoked; it simply expires within minutes.
export function logout(message = "", notifyServer = true) {
  if (notifyServer) {
    http.post("/auth/logout").catch(() => {});
  }
  session.token = null;
  session.user = null;
  clearCache(); // the next person must never be shown this one's data
  applyAccess(NO_ACCESS);
  runSignOut(); // don't leave this user's data (or search and page numbers) behind
  clearToasts();
  setAuthMode("login");
  showAuthScreen(message);
}

document.querySelectorAll('#auth-view input[type="password"]').forEach(addPasswordToggle);
$("tab-login").addEventListener("click", () => setAuthMode("login"));
$("tab-register").addEventListener("click", () => setAuthMode("register"));
$("logout").addEventListener("click", () => logout());
$("forgot-link").addEventListener("click", () => {
  $("forgot-email").value = $("email").value;
  setAuthMode("forgot");
  showResetCodeField();
});

// Ask for the reset code, and word the screen to match, if the server is set up with one.
async function showResetCodeField() {
  let required = false;
  try {
    required = (await Services.auth.resetOptions()).code_required;
  } catch {
    // Unreachable server: submitting the form will say so.
  }
  $("reset-code-field").classList.toggle("hidden", !required);
  $("forgot-form").querySelector('[type="submit"]').textContent = required ? "Continue" : "Send reset link";
  if (required && authMode === "forgot") {
    $("auth-heading-text").textContent = "Enter your email and the reset code.";
  }
}
for (const button of document.querySelectorAll(".back-to-login")) {
  button.addEventListener("click", () => {
    resetToken = null;
    clearResetFromUrl();
    clearPasswordFields();
    setAuthMode("login");
  });
}

// Run a form's request with its button disabled, showing any failure on the form.
async function submitAuthForm(form, request) {
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    await request();
  } catch (err) {
    showAuthError(err.message);
  } finally {
    submit.disabled = false;
  }
}

// "Forgot password": shows the server's answer. When no email is needed (the right reset code, or
// development without SMTP) it carries a token for an existing account, and we go straight to the
// new-password screen.
$("forgot-form").addEventListener("submit", (e) => {
  e.preventDefault();
  showAuthError("");
  showAuthInfo("");
  const email = $("forgot-email").value.trim();
  if (!email) return showAuthError("Enter your email.");
  const data = { email };
  if (!$("reset-code-field").classList.contains("hidden")) {
    data.reset_code = $("reset-code").value.trim();
    if (!data.reset_code) return showAuthError("Enter the reset code.");
  }
  submitAuthForm(e.target, async () => {
    const result = await Services.auth.forgotPassword(data);
    $("reset-code").value = "";
    // The same redirect the emailed link makes; openResetLink() picks it up.
    if (result.reset_token) location.hash = `reset-password=${encodeURIComponent(result.reset_token)}`;
    else showAuthInfo(result.detail);
  });
});

// New password: uses the reset token; success signs out every session.
$("reset-form").addEventListener("submit", (e) => {
  e.preventDefault();
  showAuthError("");
  const password = $("new-password").value;
  if (password.length < 8) return showAuthError("Password must be at least 8 characters.");
  if (password !== $("confirm-password").value) return showAuthError("The passwords don't match.");
  submitAuthForm(e.target, async () => {
    await Services.auth.resetPassword({ token: resetToken, new_password: password });
    resetToken = null;
    session.token = null;
    clearPasswordFields();
    setAuthMode("login");
    showAuthInfo("Password updated. Log in with your new password.");
  });
});

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  const register = authMode === "register";

  showAuthError("");
  showAuthInfo("");

  if (!email || !password) return showAuthError("Enter your email and password.");
  if (register) {
    if (!$("first-name").value.trim() || !$("last-name").value.trim()) {
      return showAuthError("Enter your first and last name.");
    }
    if (password.length < 8) return showAuthError("Password must be at least 8 characters.");
  }

  const submit = $("auth-submit");
  submit.disabled = true;
  showAuthError("");
  try {
    if (register) {
      await api("/users", {
        method: "POST",
        auth: false,
        json: {
          first_name: $("first-name").value.trim(),
          last_name: $("last-name").value.trim(),
          email,
          password,
        },
      });
    }
    const result = await api("/auth/login", {
      method: "POST",
      auth: false,
      form: { username: email, password },
    });
    session.token = result.access_token; // the refresh token arrived as an HttpOnly cookie
    if (register) trackSignUp("password");
    await enterApp();
  } catch (err) {
    showAuthError(err.message);
  } finally {
    submit.disabled = false;
  }
});

session.expired = (message) => logout(message, false);

export async function enterApp() {
  clearCache(); // whoever signed in may not be who was here before
  session.user = await api("/users/me");
  $("user-name").textContent = `${session.user.first_name} ${session.user.last_name}`;
  applyAccess(await Services.users.access()); // set afresh: the last user may differ
  await runBeforeEnter(); // e.g. create anything that came due, before loading
  runEnter(); // fire and forget: each renders when the API responds

  // Phones always start collapsed; elsewhere the last choice is kept.
  setSidebarCollapsed(isPhone() || localStorage.getItem(SIDEBAR_KEY) === "true");

  $("auth-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
  showView(localStorage.getItem(VIEW_KEY) || "dashboard");
}

// Opened from a password-reset email: show the new-password form instead of signing in.
// Returns false if the URL isn't a reset link.
function openResetLink() {
  const resetLink = location.hash.match(/^#reset-password=(.+)$/);
  if (!resetLink) return false;
  resetToken = decodeURIComponent(resetLink[1]);
  clearResetFromUrl();
  setAuthMode("reset");
  showAuthScreen();
  return true;
}

// Pasting the link into a tab that already has the app open changes only the fragment (no reload).
window.addEventListener("hashchange", openResetLink);

export async function boot() {
  setAuthMode("login");
  // Tokens used to live in localStorage; drop any leftover from the older version.
  localStorage.removeItem("budget-tracker-token");

  if (openResetLink()) return;

  // No access token survives a page reload (it's memory-only), so try the refresh cookie:
  // if it is still valid the user is silently signed back in.
  const result = await refreshSession();
  if (result === "offline") return showAuthScreen("Can't reach the server. Is the API running?");
  if (result !== "ok") return showAuthScreen();
  try {
    await enterApp();
  } catch (err) {
    // A 401 already went through logout(); anything else (e.g. API down) lands here.
    if (err.message !== "Unauthorized") showAuthScreen(err.message);
  }
}
