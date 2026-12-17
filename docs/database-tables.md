# Database table guide

FinSight uses a custom account system backed by `public.users`; it does not use
Supabase Auth for app sign-in. The base schema is in [`supabase/schema.sql`](../supabase/schema.sql),
and dated migrations add or change tables and columns. Apply the schema and
migrations before deploying code that depends on them. See [Supabase setup](supabase.md).

## Users and app configuration

| Table | Purpose |
| --- | --- |
| `users` | Login identity and authentication data: email, password hash, verification/reset token hashes, session version, and account deletion schedule. |
| `profiles` | User-facing profile and preferences such as name, phone, display currency, theme, and monthly income. The profile ID matches the user ID. |
| `subscriptions` | Per-user app plan, status, billing cycle, and plan period metadata. |
| `connected_sources` | Records optional broker or card provider connections and their status/metadata; it does not perform bank aggregation. |

## Accounts and ledger

| Table | Purpose |
| --- | --- |
| `accounts` | A user's bank, cash, or credit account, including balance, currency, institution, and masked account details. |
| `transactions` | The financial ledger for income, expenses, and transfers, including account links, currency/exchange details, source, and import fingerprints. |
| `categories` | User-defined transaction categories with display properties and a legacy category budget field. Period budgets are stored in `budgets`. |
| `account_reconciliations` | Audit history of a balance check: system balance, user-entered actual balance, adjustment, and note. |
| `exchange_rates` | User-entered currency conversion rates with an effective date; the app does not fetch live rates. |

## Budgets, bills, and obligations

| Table | Purpose |
| --- | --- |
| `budgets` | Per-user spending limit by category, currency, and period start, with optional rollover/carry-in. |
| `bills` | Recurring bill definition: amount, currency, frequency, next due date, and optional linked account. |
| `bill_occurrences` | Each dated instance of a recurring bill, with its amount and upcoming/paid/skipped status. |
| `bill_payments` | Payment history for bills, optionally linked to an occurrence and the resulting ledger transaction. |
| `dues` | Money the user owes or is owed, including person, currency, due date, and settlement state. |
| `due_payments` | Individual partial or final payments against a due; payment history drives the paid amount. |

## Investments and goals

| Table | Purpose |
| --- | --- |
| `investments` | Investment holdings with asset type, invested amount, current value, units, and currency. |
| `investment_transactions` | Buy, sell, SIP, or dividend activity associated with an investment. |
| `goals` | Savings or financial goal target, current amount, target date, priority, and currency. |
| `goal_contributions` | Contribution history for goals; the goal's current amount is updated alongside each contribution. |

## Imports and SMS processing

| Table | Purpose |
| --- | --- |
| `import_batches` | Summary/history for CSV and SMS imports, including counts of imported, duplicate, and failed rows. |
| `sms_processing_jobs` | Durable per-user SMS scan job status and progress. Completed candidates remain available for review; jobs expire after seven days. |
| `sms_processing_items` | Regex-approved SMS messages queued for parsing, with retry state and extracted candidate data. Raw SMS text is transient and is cleared after successful extraction or expiry. |

Most finance rows are scoped by `user_id`; child records reference their parent record as well. The SMS queue is an exception to normal app-table access: it is restricted to the SMS service's server-side Supabase credentials, and the mobile app cannot query raw queued messages directly.
