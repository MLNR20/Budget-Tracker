import { Services } from "../api/services.js";
import { enterApp, showAuthError, showAuthInfo } from "./auth.js";
import { $ } from "../core/dom.js";
import { session } from "../core/session.js";

/* ------------------------------------------------------------------ */
/* Sign in with Google (Firebase)                                      */
/* ------------------------------------------------------------------ */

const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/13.5.1";
export let firebase = null; // { app, auth, sdk, config } once loaded

// Shows the Google button if the server has Firebase settings. Loaded ahead of the click, because
// browsers only allow a popup opened directly by one.
async function setUpGoogleSignIn() {
  try {
    const { config } = await Services.google.config();
    if (!config) return;
    const [{ initializeApp }, sdk] = await Promise.all([
      import(`${FIREBASE_SDK}/firebase-app.js`),
      import(`${FIREBASE_SDK}/firebase-auth.js`),
    ]);
    const app = initializeApp(config);
    // Firebase only proves who this is; our own server keeps the session, so Firebase keeps none.
    const auth = sdk.initializeAuth(app, {
      persistence: sdk.inMemoryPersistence,
      popupRedirectResolver: sdk.browserPopupRedirectResolver,
    });
    firebase = { app, auth, sdk, config };
    $("google-signin").classList.remove("hidden");
  } catch {
    // Firebase blocked or unreachable: email and password still work.
  }
}

// Recorded in Firebase Analytics. Loaded only now, so it never sees a password-reset link's address.
export async function trackSignUp(method) {
  if (!firebase?.config.measurementId) return;
  try {
    const { getAnalytics, isSupported, logEvent } = await import(`${FIREBASE_SDK}/firebase-analytics.js`);
    if (await isSupported()) logEvent(getAnalytics(firebase.app), "sign_up", { method });
  } catch {
    // Analytics is often blocked; signing up doesn't depend on it.
  }
}

// Opens Google's popup and returns Firebase's proof of who signed in. Call it straight from a click.
export async function googleIdToken() {
  const { auth, sdk } = firebase;
  const { user } = await sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
  const idToken = await user.getIdToken();
  await sdk.signOut(auth);
  return idToken;
}

// What to show for a failed Google step: nothing if the popup was simply closed.
export function googleErrorMessage(err) {
  if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(err.code)) return "";
  return err.code ? `Google sign-in failed (${err.code}).` : err.message;
}

$("google-button").addEventListener("click", async () => {
  const button = $("google-button");
  button.disabled = true;
  showAuthError("");
  showAuthInfo("");
  try {
    const result = await Services.google.signIn(await googleIdToken());
    session.token = result.access_token;
    if (result.created) trackSignUp("google");
    await enterApp();
  } catch (err) {
    showAuthError(googleErrorMessage(err));
  } finally {
    button.disabled = false;
  }
});

setUpGoogleSignIn();
