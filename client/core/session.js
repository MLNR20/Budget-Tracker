// Who is signed in. The access token lives in memory only (never localStorage), so a script
// injected into the page can't read a long-lived credential. The refresh token is an HttpOnly
// cookie that JavaScript can't read at all; it is only used by refreshSession() in api/http.js.
export const session = {
  token: null,
  user: null,
  expired: () => {}, // auth/auth.js sets what happens when the session can't be renewed
};
