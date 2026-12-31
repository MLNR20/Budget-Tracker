/* Resets every page on logout, then starts the app. Loaded last. */

/* ------------------------------ reset ----------------------------- */

// Called on logout, so the next person to sign in starts clean.
function resetPages() {
  for (const page of [transactionPage, cardsPage, banksPage, budgetsPage, recurringPage, goalsPage]) {
    page.reset();
  }
  dashboardTable.reset();
  rolesPage.reset();
  accountsPage.reset();
  pagesPage.reset();
  auditPage.reset();
  resetExpenses();
  resetAnalytics();
  clearToasts();
  dashboardCards.reset();
  $("dashboard-cards").replaceChildren();
  summaryRequestId += 1;
  transactionCount = 0;
  for (const card of Object.values(statCards)) card.set(money(0));
  showTransactionsError("");
  goalsState = freshGoalsState();
  $("goal-detail").replaceChildren();
  $("view-profile").replaceChildren();
  lastCatchUp = 0;
}

/* ------------------------------ start ----------------------------- */

boot(); // defined in app.js; started here so every page exists first
