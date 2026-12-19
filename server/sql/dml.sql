-- ============================================================================
-- Budget Tracker: Data Manipulation Language (DML)
-- Target: PostgreSQL (the statements below also run on SQLite)
-- Schema source: server/entities/*.py
--
-- GENERAL SYNTAX
--   INSERT INTO table_name (column1, column2, ...) VALUES (value1, value2, ...);
--   SELECT column1, column2 FROM table_name WHERE condition ORDER BY column1;
--   UPDATE table_name SET column1 = value1, ... WHERE condition;
--   DELETE FROM table_name WHERE condition;
--
-- RULES FOR THIS SCHEMA
--   * id is auto-generated. Never insert it.
--   * Column defaults live in the Python code, not in the database, so every
--     INSERT must supply date_created, date_updated, is_active and the other
--     NOT NULL columns.
--   * date_updated does not change by itself. Set it in every UPDATE.
--   * type is 'income' or 'expense'. frequency is 'daily', 'weekly', 'monthly'
--     or 'yearly'. The database does not check these, so spell them exactly.
--   * email is stored in lowercase.
--
-- SAFETY: the script ends with ROLLBACK, so running the whole file saves nothing.
-- Every UPDATE and DELETE is limited to the sample user.
-- ============================================================================

BEGIN;


-- ============================================================================
-- 1. users
-- ============================================================================

-- hashed_password is a placeholder: real accounts are created through the API,
-- which stores an Argon2id hash. This sample user cannot log in.
INSERT INTO users (first_name, last_name, email, hashed_password, date_created, date_updated, is_active)
VALUES ('Sample', 'User', 'sample.user@example.com', 'not-a-real-hash',
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE);

SELECT id, first_name, last_name, email, is_active
FROM users
WHERE email = 'sample.user@example.com';

UPDATE users
SET first_name = 'Demo', date_updated = CURRENT_TIMESTAMP
WHERE email = 'sample.user@example.com';


-- ============================================================================
-- 2. budgets
-- ============================================================================

INSERT INTO budgets (user_id, name, current_amount, date_created, date_updated, is_active)
SELECT id, 'Food', 10000.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

INSERT INTO budgets (user_id, name, current_amount, date_created, date_updated, is_active)
SELECT id, 'Travel Fund', 15000.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

SELECT id, name, current_amount
FROM budgets
WHERE user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
ORDER BY id;

UPDATE budgets
SET current_amount = current_amount + 2000.00, date_updated = CURRENT_TIMESTAMP
WHERE name = 'Food'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 3. cards  (slices of a budget)
-- ============================================================================

-- The cards of one budget should not total more than its current_amount.
-- icon is a Bootstrap Icons name without the "bi-" prefix.
INSERT INTO cards (user_id, budget_id, name, icon, amount, date_created, date_updated, is_active)
SELECT b.user_id, b.id, 'Groceries', 'cart', 6000.00, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM budgets b
JOIN users u ON u.id = b.user_id
WHERE u.email = 'sample.user@example.com' AND b.name = 'Food';

-- Each budget with how much is split into cards and how much is left.
SELECT b.id,
       b.name,
       b.current_amount,
       COALESCE(SUM(c.amount), 0)                    AS allocated,
       b.current_amount - COALESCE(SUM(c.amount), 0) AS unallocated
FROM budgets b
LEFT JOIN cards c ON c.budget_id = b.id
WHERE b.user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
GROUP BY b.id, b.name, b.current_amount
ORDER BY b.id;

UPDATE cards
SET amount = 5500.00, icon = 'basket', date_updated = CURRENT_TIMESTAMP
WHERE name = 'Groceries'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 3b. banks  (the banks a user keeps money in)
-- ============================================================================

-- A user can't have two banks with the same name (ignoring case); the API checks this.
-- icon is a Bootstrap Icons name without the "bi-" prefix.
INSERT INTO banks (user_id, name, icon, date_created, date_updated, is_active)
SELECT id, 'BDO', 'bank', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

SELECT id, name, icon
FROM banks
WHERE user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
ORDER BY name;

UPDATE banks
SET name = 'BPI', icon = 'briefcase', date_updated = CURRENT_TIMESTAMP
WHERE name = 'BDO'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

DELETE FROM banks
WHERE name = 'BPI'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 4. transactions  (date_created is the transaction date)
-- ============================================================================

INSERT INTO transactions (user_id, description, amount, type, category, date_created, date_updated, is_active)
SELECT id, 'November salary', 30000.00, 'income', 'Salary',
       '2026-11-15 12:00:00+00', CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

INSERT INTO transactions (user_id, description, amount, type, category, date_created, date_updated, is_active)
SELECT id, 'Weekly groceries', 1850.50, 'expense', 'Food',
       '2026-11-20 12:00:00+00', CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

-- Newest first.
SELECT id, date_created, description, type, category, amount
FROM transactions
WHERE user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
ORDER BY date_created DESC, id DESC
LIMIT 100 OFFSET 0;

-- Totals by type and category for one month.
SELECT type, category, COUNT(*) AS entries, SUM(amount) AS total
FROM transactions
WHERE user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
  AND date_created >= '2026-11-01 00:00:00+00'
  AND date_created <  '2026-12-01 00:00:00+00'
GROUP BY type, category
ORDER BY type, total DESC;

UPDATE transactions
SET amount = 1900.00, date_updated = CURRENT_TIMESTAMP
WHERE description = 'Weekly groceries'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 5. recurring_transactions
-- ============================================================================

-- A new rule starts with next_run_date = start_date and occurrences_generated = 0.
INSERT INTO recurring_transactions
       (user_id, description, amount, type, category, frequency, start_date, end_date,
        next_run_date, occurrences_generated, date_created, date_updated, is_active)
SELECT id, 'Rent', 8000.00, 'expense', 'Housing', 'monthly', '2026-12-01', NULL,
       '2026-12-01', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

-- Active rules in the order they will next run.
SELECT id, description, amount, frequency, next_run_date
FROM recurring_transactions
WHERE user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
  AND is_active = TRUE
ORDER BY next_run_date, id;

-- Pause a rule (set is_active = TRUE to resume it).
UPDATE recurring_transactions
SET is_active = FALSE, date_updated = CURRENT_TIMESTAMP
WHERE description = 'Rent'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 6. goals
-- ============================================================================

INSERT INTO goals
       (user_id, name, target_amount, start_date, target_date, plan, is_achieved,
        date_created, date_updated, is_active)
SELECT id, 'Japan Trip', 80000.00, '2026-11-01', '2027-10-31', 'Save every payday.', FALSE,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

-- Open goals first, soonest deadline first.
SELECT id, name, target_amount, target_date, is_achieved
FROM goals
WHERE user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
ORDER BY is_achieved, target_date NULLS LAST, id;

UPDATE goals
SET target_amount = 90000.00, date_updated = CURRENT_TIMESTAMP
WHERE name = 'Japan Trip'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 7. goal_budgets  (a budget can fund only one goal: budget_id is unique)
-- ============================================================================

INSERT INTO goal_budgets (user_id, goal_id, budget_id, date_created, date_updated, is_active)
SELECT g.user_id, g.id, b.id, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM goals g
JOIN budgets b ON b.user_id = g.user_id
JOIN users u   ON u.id = g.user_id
WHERE u.email = 'sample.user@example.com'
  AND g.name = 'Japan Trip'
  AND b.name = 'Travel Fund';

-- Goal progress: amount funded by the assigned budgets.
SELECT g.id,
       g.name,
       g.target_amount,
       COALESCE(SUM(b.current_amount), 0) AS funded_amount
FROM goals g
LEFT JOIN goal_budgets gb ON gb.goal_id = g.id
LEFT JOIN budgets b       ON b.id = gb.budget_id
WHERE g.user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
GROUP BY g.id, g.name, g.target_amount
ORDER BY g.id;


-- ============================================================================
-- 8. goal_expenses
-- ============================================================================

-- planned_date should not be after the goal's target_date.
INSERT INTO goal_expenses
       (user_id, goal_id, description, amount, planned_date, notes, is_paid,
        date_created, date_updated, is_active)
SELECT g.user_id, g.id, 'Plane tickets', 25000.00, '2027-06-01', NULL, FALSE,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM goals g
JOIN users u ON u.id = g.user_id
WHERE u.email = 'sample.user@example.com' AND g.name = 'Japan Trip';

-- Dated expenses in date order, undated ones last.
SELECT id, goal_id, description, amount, planned_date, is_paid
FROM goal_expenses
WHERE user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com')
ORDER BY planned_date NULLS LAST, id;

UPDATE goal_expenses
SET is_paid = TRUE, date_updated = CURRENT_TIMESTAMP
WHERE description = 'Plane tickets'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 9. refresh_tokens  (only the SHA-256 hash of a token is stored)
-- ============================================================================

INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at, date_created, date_updated, is_active)
SELECT id, '1111111111111111111111111111111111111111111111111111111111111111',
       '2026-12-06 00:00:00+00', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

SELECT id, user_id, expires_at, revoked_at
FROM refresh_tokens
WHERE token_hash = '1111111111111111111111111111111111111111111111111111111111111111';

-- Sign out everywhere: revoke every live token.
UPDATE refresh_tokens
SET revoked_at = CURRENT_TIMESTAMP, date_updated = CURRENT_TIMESTAMP
WHERE revoked_at IS NULL
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- 10. password_reset_tokens  (single use; only the hash is stored)
-- ============================================================================

INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, used_at, date_created, date_updated, is_active)
SELECT id, '2222222222222222222222222222222222222222222222222222222222222222',
       '2026-12-06 00:00:00+00', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE
FROM users
WHERE email = 'sample.user@example.com';

-- A token is usable only if it is unused and not expired.
SELECT id, user_id, expires_at
FROM password_reset_tokens
WHERE token_hash = '2222222222222222222222222222222222222222222222222222222222222222'
  AND used_at IS NULL
  AND expires_at > CURRENT_TIMESTAMP;

UPDATE password_reset_tokens
SET used_at = CURRENT_TIMESTAMP, date_updated = CURRENT_TIMESTAMP
WHERE used_at IS NULL
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');


-- ============================================================================
-- DELETE statements  (child tables first)
-- ============================================================================

-- Remove used or expired reset tokens.
DELETE FROM password_reset_tokens
WHERE (used_at IS NOT NULL OR expires_at < CURRENT_TIMESTAMP)
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

-- Remove revoked or expired refresh tokens. (The app keeps revoked tokens until
-- they expire so it can detect reuse; do the same on real data.)
DELETE FROM refresh_tokens
WHERE (revoked_at IS NOT NULL OR expires_at < CURRENT_TIMESTAMP)
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

DELETE FROM goal_expenses
WHERE description = 'Plane tickets'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

-- Unassign a budget from its goal. The goal and the budget both stay.
DELETE FROM goal_budgets
WHERE budget_id IN (
    SELECT b.id
    FROM budgets b
    JOIN users u ON u.id = b.user_id
    WHERE u.email = 'sample.user@example.com' AND b.name = 'Travel Fund'
);

-- Also removes the goal's expenses and budget assignments (ON DELETE CASCADE).
DELETE FROM goals
WHERE name = 'Japan Trip'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

-- Transactions the rule already created stay.
DELETE FROM recurring_transactions
WHERE description = 'Rent'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

DELETE FROM transactions
WHERE description = 'Weekly groceries'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

DELETE FROM cards
WHERE name = 'Groceries'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

-- Also removes the budget's cards and goal assignment (ON DELETE CASCADE).
DELETE FROM budgets
WHERE name = 'Food'
  AND user_id = (SELECT id FROM users WHERE email = 'sample.user@example.com');

-- Soft delete: keep the data but block the account from logging in.
UPDATE users
SET is_active = FALSE, date_updated = CURRENT_TIMESTAMP
WHERE email = 'sample.user@example.com';

-- Hard delete: also removes everything the user owns (ON DELETE CASCADE).
DELETE FROM users
WHERE email = 'sample.user@example.com';


-- Nothing above is saved. Change to COMMIT only if you mean to keep the changes.
ROLLBACK;
