# FinSight UI and product quality review

## Capture scope

Captured the accessible authentication screens with Playwright and Expo Web at 1440×1000 and 390×844:

- Sign in: dark and light theme
- Create account: dark theme
- Reset password: dark theme

The app starts at authentication and this workspace did not contain a signed-in session. I could not open the Overview, Activity, Planning, Wealth, More, onboarding, or detail screens in a running session. Findings about those areas below come from their source and the existing product migration plan, not a visual or end-to-end verification. No tests were run.

## UX assessment

The authentication experience is coherent and visually consistent. Branding, page purpose, field labels, primary actions, theme switching, and the sign-in/create-account/reset paths are easy to identify. The mobile registration form fits the 390px viewport and keeps comfortable touch targets. The desktop layout has a large amount of open space, but the focused form remains readable and centered.

Highest-value improvements:

1. **Make the first useful action clearer.** The sign-in screen is the first impression, while the product's strongest differentiator is a useful manual finance workflow. A short promise and an optional “See how it works” preview would help new users decide whether to register. Keep the preview local and sample-only; never mix it with a user's ledger.
2. **Reduce registration effort.** Phone number is required in the visible form even though the documented core workflows are account tracking and email verification. Confirm whether phone is operationally required. If it is not, make it optional and defer it until a feature needs it. Add browser autofill hints and field-specific validation guidance.
3. **Strengthen recovery feedback.** Verify email verification, resend, reset, expired-link, rate-limit, and offline states for both themes. Show a clear next step and preserve the email the user just entered.
4. **Review accessibility with assistive technology.** Labels and accessible control roles are present in several parts of the app. Check focus order, keyboard operation, screen-reader names, error announcements, color contrast, and larger text on the complete signed-in flows.
5. **Keep unavailable features honest.** The source still exposes provider-connection and paid-plan UI while those integrations/checkout are unavailable. Hide these entry points or label them plainly as unavailable before a user starts setup; avoid implying a live connection or purchase is possible.

## Product and implementation findings

The app already has broad feature coverage in source: manual ledger and accounts, categories, lending, recurring bills, budgets, goals, investments, net worth, health score, reports, CSV import/export, exchange rates, settings, backup/restore, and explicit Android SMS review. That breadth makes navigation and integration status the main product risk: users need to know what works, what needs setup, and what is absent.

The repository's `docs/product-migration-plan.md` already identifies the main unfinished release work. The plan below restates it as a practical, no-extra-cost order of work.

### P0 — Complete a trustworthy release inventory

- Create one table covering every screen and action, with `working`, `partial`, or `unavailable`, the API path, persistence table, platform, and evidence.
- Mark live bank aggregation as removed; mark broker/card connections and paid checkout unavailable. Make screen copy match that state.
- Use one representative synthetic dataset for manual entry, transfer, refund, recurring bill, partial payment, duplicate import, multi-currency, and month-end dates. Keep it clearly separate from real accounts.
- Decide the support channel and response commitment; the existing product plan calls this an open product decision.

### P1 — Verify the core ledger and account recovery

- Apply all migrations to a staging Supabase project and verify from a database backup/restore copy before production.
- Walk through register, verify email, sign in, sign out, reset, expired reset, lockout, account deletion, and deletion cancellation.
- Validate account ownership on every read/write and child record. Reconcile transaction edits/deletes, transfers, bill payments, CSV commits, and SMS commits against account balances.
- Keep production secrets out of the Expo client. Document required API, database, SMS, and mail configuration, and use a local mail catcher during development rather than paying for an extra service.

### P2 — Finish import usability and guided setup

- Add CSV file selection on web and mobile, then let users correct invalid rows before retrying the preview. Keep the existing pasted-CSV path as a fallback.
- Show import totals, skipped duplicates, row errors, and the source file name after commit.
- Walk through onboarding with zero accounts and with existing accounts; ensure every optional step can be skipped and resumed safely.
- Make empty states actionable: explain the benefit, offer one primary action, and link to a short example instead of showing a blank chart or dead-end list.

### P3 — Improve planning, reports, and platform quality

- Add configurable budget alert thresholds (the current product plan lists this as missing); let users change or disable alerts.
- Ensure each summary shows date range, currency, data coverage, and links to the records behind the number. Avoid implying complete financial coverage when users only entered some sources.
- Verify Android and iOS behavior for CSV sharing/import, keyboard and safe areas, SMS permission denial/retry, and account deletion.
- Exercise small phones, tablet, desktop, light/dark theme, large text, keyboard-only navigation, and screen readers. Fix layout overflow and inaccessible controls before adding more features.

### P4 — Operational readiness without new paid services

- For a single backend instance, keep the existing in-process auth throttling and set conservative limits. Do not scale to multiple replicas until a shared rate-limit store is available.
- Add structured, privacy-safe logs and a small health checklist for API, database connectivity, SMS service, and migration version. Never log raw SMS or credentials.
- Document and rehearse backup restore, purge scheduling, and the seven-day deletion promise. Do not promise backup deletion until the deployment's backup retention and purge monitoring support it.
- Keep paid checkout, bank aggregation, and automated SMS monitoring out of the release scope. Manual entry, CSV, and opt-in reviewed Android SMS are enough for a no-cost first release.

## No-cost working approach

Use existing project dependencies, local scripts, Supabase SQL editor, the current test suites, Android/iOS emulators, and the existing API. Build one phase at a time and use the synthetic acceptance dataset to verify behavior. Avoid paid bank feeds, paid checkout, paid analytics, and new SaaS dependencies. Where an external operational service is required (email delivery, production hosting, database backups), use an existing account/infrastructure if available; otherwise treat it as a release prerequisite instead of promising a free production setup.

## Screenshots

See the PNGs in this folder. Filenames encode screen, theme where relevant, and viewport.
