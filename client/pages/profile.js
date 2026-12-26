/* The Profile page. */

/* ---------------------------- profile ----------------------------- */
/* Who you are signed in as: edit your details, change your password.  */
/* `currentUser`, `logout()` and `showAuthInfo()` come from app.js.    */

const fullName = (user) => `${user.first_name} ${user.last_name}`;
const initialsOf = (user) => `${user.first_name[0] || ""}${user.last_name[0] || ""}`.toUpperCase();
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

function profileSummaryHtml(user) {
  const since = new Date(user.date_created).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  return `
    <span class="flex size-14 shrink-0 items-center justify-center rounded-full bg-blue-600 text-lg font-semibold text-white" aria-hidden="true">${escapeHtml(initialsOf(user))}</span>
    <div class="min-w-0">
      <p class="truncate text-lg font-semibold">${escapeHtml(fullName(user))}</p>
      <p class="truncate text-sm text-slate-500">${escapeHtml(user.email)}</p>
      <p class="text-xs text-slate-400">Member since ${since}</p>
    </div>`;
}

async function loadProfile() {
  const view = $("view-profile");
  try {
    currentUser = await Services.users.me(); // not the copy from login: it may have changed
  } catch (err) {
    if (err.message === "Unauthorized") return;
    view.textContent = err.message;
    return;
  }

  view.innerHTML = `
    <div class="page">
      <section class="panel">
        <div data-part="header"></div>
        <div data-part="summary" class="mb-6 flex items-center gap-4 rounded-xl bg-slate-50 p-4"></div>
        <p data-part="info" class="mb-4 hidden rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status"></p>
        <div class="grid gap-8 lg:grid-cols-2">
          <div>
            <h3 class="mb-4 text-lg font-semibold">Account details</h3>
            <div data-part="details"></div>
          </div>
          <div>
            <h3 class="mb-1 text-lg font-semibold">Change password</h3>
            <p class="mb-4 text-sm text-slate-500">You will be signed out everywhere afterwards.</p>
            <div data-part="password"></div>
          </div>
          <div data-part="google-section" class="hidden">
            <h3 class="mb-1 text-lg font-semibold">Google sign-in</h3>
            <p data-part="google-text" class="mb-4 text-sm text-slate-500"></p>
            <div data-part="google"></div>
          </div>
        </div>
      </section>
    </div>`;
  const part = (name) => view.querySelector(`[data-part="${name}"]`);
  const showInfo = (message) => {
    part("info").textContent = message;
    part("info").classList.toggle("hidden", !message);
  };

  createPageHeader(part("header"), { title: "Profile", description: "Your account details and password." });
  part("summary").innerHTML = profileSummaryHtml(currentUser);
  // Only offered when the server has Firebase settings.
  function showGoogle() {
    if (!firebase) return;
    part("google-section").classList.remove("hidden");
    part("google").replaceChildren();
    if (currentUser.google_connected) {
      part("google-text").textContent = "Connected. You can sign in with Google or your password.";
      return;
    }
    part("google-text").textContent = `Sign in with the Google account for ${currentUser.email} too.`;
    createDynamicForm(part("google"), {
      layout: "grid gap-4",
      submitLabel: "Connect Google",
      submitIcon: "google",
      fields: [
        { name: "current_password", label: "Current password", type: "password", maxLength: 128, autocomplete: "current-password", required: true, requiredMessage: "Enter your current password." },
      ],
      onSubmit: async ({ current_password }) => {
        let idToken;
        try {
          idToken = await googleIdToken();
        } catch (err) {
          const message = googleErrorMessage(err);
          if (message) throw new Error(message);
          return;
        }
        currentUser = await Services.users.connectGoogle({ id_token: idToken, current_password });
        showGoogle();
        showInfo("Google connected.");
      },
    });
  }
  showGoogle();

  // The server stores emails lowercased, so a change of capitals alone isn't a change.
  const emailChanged = (email) => email.toLowerCase() !== currentUser.email.toLowerCase();

  createDynamicForm(part("details"), {
    layout: "grid gap-4 sm:grid-cols-2",
    submitLabel: "Save changes",
    submitIcon: "check-lg",
    fields: [
      { name: "first_name", label: "First name", maxLength: 50, autocomplete: "given-name", required: true, requiredMessage: "Enter your first name.", value: currentUser.first_name },
      { name: "last_name", label: "Last name", maxLength: 50, autocomplete: "family-name", required: true, requiredMessage: "Enter your last name.", value: currentUser.last_name },
      {
        name: "email",
        label: "Email",
        type: "email",
        maxLength: 255,
        autocomplete: "email",
        required: true,
        requiredMessage: "Enter your email.",
        value: currentUser.email,
        span: "sm:col-span-2",
        validate: (email) => (EMAIL_PATTERN.test(email) ? "" : "Enter a valid email address."),
      },
      {
        name: "current_password",
        label: "Current password",
        type: "password",
        maxLength: 128,
        autocomplete: "current-password",
        required: true,
        requiredMessage: "Enter your current password to change your email.",
        span: "sm:col-span-2",
      },
    ],
    // The password is only asked for (and sent) when the email is being changed.
    onChange: ({ email }, form) => form.setHidden("current_password", !emailChanged(email)),
    onSubmit: async ({ current_password, ...values }, form) => {
      if (emailChanged(values.email)) values.current_password = current_password;
      currentUser = await Services.users.updateMe(values);
      form.set({ email: currentUser.email, current_password: "" });
      form.setHidden("current_password", true);
      $("user-name").textContent = fullName(currentUser);
      part("summary").innerHTML = profileSummaryHtml(currentUser);
      showInfo("Profile updated.");
    },
  });

  const password = createDynamicForm(part("password"), {
    layout: "grid gap-4",
    submitLabel: "Change password",
    submitIcon: "key",
    fields: [
      { name: "current_password", label: "Current password", type: "password", maxLength: 128, autocomplete: "current-password", required: true, requiredMessage: "Enter your current password." },
      {
        name: "new_password",
        label: "New password",
        type: "password",
        maxLength: 128,
        autocomplete: "new-password",
        required: true,
        requiredMessage: "Enter a new password.",
        validate: (value) => (value.length < 8 ? "Use at least 8 characters." : ""),
      },
      {
        name: "confirm_password",
        label: "Confirm new password",
        type: "password",
        maxLength: 128,
        autocomplete: "new-password",
        required: true,
        requiredMessage: "Confirm your new password.",
        validate: (value, all) => (value !== all.new_password ? "The passwords don't match." : ""),
      },
    ],
    onSubmit: async ({ current_password, new_password }) => {
      await Services.users.changePassword({ current_password, new_password });
      // The server signed every session out, so leave the app and ask for the new password.
      logout("", false);
      showAuthInfo("Password changed. Log in with your new password.");
    },
  });
  password.setHint("new_password", "At least 8 characters.");
}
