// The app's entry point: sets up the shell and every page, then signs in.
import { boot } from "./auth/auth.js";
import "./core/navigation.js";
import "./core/navbar-search.js";
import "./core/theme.js";
import "./core/fullscreen.js";
import "./auth/google.js";
import "./pages/shared.js";
import "./pages/transaction-columns.js";
import "./pages/transactions.js";
import "./pages/recurring.js";
import "./pages/categories.js";
import "./pages/dashboard-charts.js";
import "./pages/dashboard.js";
import "./pages/cards.js";
import "./pages/banks.js";
import "./pages/debtors.js";
import "./pages/debts.js";
import "./pages/budgets.js";
import "./pages/goals.js";
import "./pages/profile.js";
import "./pages/users.js";
import "./pages/roles.js";
import "./pages/page-access.js";
import "./pages/audit-logs.js";
import "./pages/expenses.js";
import "./pages/analytics.js";

boot();
