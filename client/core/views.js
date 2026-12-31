// Pages register themselves here, so the navigation and sign-in code never import a page.
const loaders = new Map();
const beforeEnterHooks = [];
const enterHooks = [];
const signOutHooks = [];
const searches = new Map(); // view -> look for text in that page's list

export const onShow = (view, load) => loaders.set(view, load);
export const onBeforeEnter = (hook) => beforeEnterHooks.push(hook); // awaited before the first page shows
export const onEnter = (hook) => enterHooks.push(hook); // started after signing in, not awaited
export const onSignOut = (hook) => signOutHooks.push(hook); // forget the last user's data

export const loadView = (view) => loaders.get(view)?.();

export const onSearch = (view, search) => searches.set(view, search);
export const searchableViews = () => [...searches.keys()];
export const searchView = (view, text) => searches.get(view)?.(text);

export async function runBeforeEnter() {
  for (const hook of beforeEnterHooks) await hook();
}

export const runEnter = () => enterHooks.forEach((hook) => hook());
export const runSignOut = () => signOutHooks.forEach((hook) => hook());
