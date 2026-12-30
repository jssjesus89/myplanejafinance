# User Manual — Consultor Financeiro

> Version 1.13 - Updated December 28, 2026
>
> This manual is the official product usage source in English. The **User manual** page inside the
> application (when the interface language is **English (US)**) renders exactly this file. In
> Portuguese, the application renders `docs/USER_MANUAL.md`.

## Summary

1. [Overview](#1-overview)
2. [Getting started](#2-getting-started)
3. [Security and privacy](#3-security-and-privacy)
4. [Checking account dashboard](#4-checking-account-dashboard)
5. [Transactions](#5-transactions)
6. [Statement and document import](#6-statement-and-document-import)
7. [Corporate reimbursements](#7-corporate-reimbursements)
8. [Exchange and indicators](#8-exchange-and-indicators)
9. [Investments](#9-investments)
10. [Amortization simulator](#10-amortization-simulator)
11. [Security settings](#11-security-settings)
12. [Frequently asked questions](#12-frequently-asked-questions)
13. [Troubleshooting](#13-troubleshooting)
14. [Advisor report](#14-advisor-report)
15. [Monthly evolution](#15-monthly-evolution)
16. [Credit card](#16-credit-card)
17. [Payslip and Brazilian labor deductions](#17-payslip-and-brazilian-labor-deductions)
18. [Spending drill-down by category](#18-spending-drill-down-by-category)
19. [Work expenses and expense reports](#19-work-expenses-and-expense-reports)
20. [Language and semantic colors](#20-language-and-semantic-colors)
21. [Visual Lab and chart privacy](#21-visual-lab-and-chart-privacy)
22. [Install on mobile (Android & iPhone)](#22-install-on-mobile-android--iphone)
23. [Transaction duplicates](#23-transaction-duplicates)

---

## 1. Overview

**Consultor Financeiro** organizes your personal financial life in one place: income, expenses,
debts, wealth, foreign exchange and investments. Its key differentiator is **privacy by design**:

- Statements are read **100% in your browser**. The original file is never sent to the server.
- Before any request, CPF, CNPJ, card, branch, account, IBAN, Pix key, address and contract numbers
  are removed by a local sanitization engine.
- The server receives only the strict minimum: date, clean merchant description, amount,
  installment, category and reimbursement flag.

### What each area offers

| Area | Purpose |
| --- | --- |
| Dashboard | **Checking account**, **Credit card**, **Work expenses** and **Payslip** panels with period filters, category drill-down, reimbursements and expense reports. |
| Payslip | Earnings, deductions with Brazilian labor legal basis, informative FGTS, bases, payroll loans and indicators for the latest payslip. |
| Credit card | Invoice, cycle, limits, categories and detailed card purchases. |
| Transactions | Create, edit and delete income and expenses, inline and bulk reclassification, and the **Categories** panel (income and expense categories with color and keywords, editing and deleting custom categories with **Other Income** or **Other** fallback). |
| Import statement | Local reading of statements, payslips, invoices, financing, bills and images (OCR) with preview and privacy seal. |
| Advisor report | Executive diagnosis, leak map, debt plan by CET and 3-phase investments. |
| Monthly evolution | Month-by-month comparison of income, expenses, debts and investments, with status and tips. |
| Refunds | Control of corporate money and the protected reimbursement pocket. |
| Exchange | USD/BRL and EUR/BRL quotes refreshed every 30 seconds plus a calculator. |
| Investments | 3-phase suggestions, product comparison and Selic/CDI rates. |
| Simulator | Reverse amortization: find out how much extra to pay to shorten a debt. |
| Settings | Password, 2FA, language, privacy and active account policies. |
| Manual | This documentation, always up to date with the product. |

---

## 2. Getting started

### 2.1 Creating the account

1. Open the landing page and click **Create account**.
2. Enter your first name, email and a strong password.
3. Read and accept the Terms of Use and the Privacy Policy (LGPD). Both documents are also publicly
   available at `/termos` and `/privacidade`.
4. The account is created and the session starts **immediately**: you go straight to the dashboard,
   with no email confirmation.
5. Before opening the dashboard, the system shows **10 single-use recovery codes**. Use **Copy all**
   or **Download file (.txt)**, store them somewhere safe and check *I saved my recovery codes in a
   safe place*. Without this confirmation, the dashboard is not released.

### 2.2 About email verification

- Email verification is **disabled** to eliminate domain and sending costs.
- Email is only a **login identifier**; no message is sent at sign-up nor during password recovery.
- Recovery is done using **recovery codes** (generated at sign-up) or the **TOTP code** from an
  authenticator app when 2FA is enabled.
- As a compensation, use a strong password (minimum 10 characters with uppercase, lowercase, number
  and symbol) and **enable 2FA** in **Settings** right after creating the account.

### 2.3 Signing in

1. Enter email and password.
2. If 2FA is enabled, enter the 6-digit code from your authenticator app.
3. The session lasts **24 hours by default** (configurable via `SESSION_MAX_AGE_HOURS`, 1–168 hours), stored in the hardened `__Host-cf_session` cookie in production
   official environment (HttpOnly, Secure, SameSite=Strict, Path=/, no Domain), and is renewed only on
   a new sign-in.

The lockout is scoped to **email + device/IP**: after **5 invalid attempts** from the same device,
only that pair is locked for **15 minutes**, so you can still sign in normally from another trusted
device. The lock expires automatically and the message shows the remaining attempts and the actual
waiting minutes. If many global failures hit your account from multiple devices (15 failures in 60
minutes), the app applies an extra protection: it requires the anti-bot check (Cloudflare Turnstile)
when enabled in the environment, or a short 5-minute backoff. You will see a notice on the Dashboard
and the record under **Settings → Recent security activity** if someone tried to sign in to your
account.

### 2.4 Recovering a forgotten password

1. On the sign-in screen, click **Forgot my password**.
2. Choose one of the tabs:
   - **Recovery code** — enter your email, one of the 10 codes saved at sign-up and the new password.
   - **Authenticator app (2FA)** — enter your email, the 6-digit authenticator code and the new
     password. This option only appears for accounts with 2FA enabled and does not consume a recovery
     code.
3. The new password must be strong and cannot repeat your **last 3** passwords.
4. After resetting, all old sessions are invalidated and the login lock is cleared.

> Each recovery code works **only once**. If you run out of codes, open **Settings → Recovery codes**
> and generate new ones by entering your current password.

### 2.5 Mandatory password renewal

The security policy requires a new password every **15 days**. When the period is reached:

- The dashboard and all APIs are blocked.
- You are directed to the **Renew password** screen.
- The new password cannot match your **last 3** passwords.
- After the change, all old sessions are invalidated.

### 2.6 Demo mode

In demo mode data lives in memory and is not persisted across restarts. The demo account is
`demo@consultor.finance` / `Demo@12345`. The interface shows a **demo** badge and the settings screen
marks the mode. In production (`VERCEL_ENV=production`) the app **refuses to start** with
`DEMO_MODE=true` (fail-closed); demo mode is restricted to local development and evaluation.

---

## 3. Security and privacy

### 3.1 Account protections

- Strong password with bcrypt hash (cost 12) and history of the last 3 passwords.
- Optional TOTP 2FA with 10 single-use recovery codes.
- Session in the hardened `__Host-cf_session` cookie (`HttpOnly`, `Secure`, `SameSite=Strict`,
  `Path=/`, no `Domain`) with a 24-hour default expiration (configurable via `SESSION_MAX_AGE_HOURS`),
  per-`jti` logout revocation in Upstash Redis (fail-closed in production) and invalidation by session
  version; legacy `cf_session` is ignored in production and cleared on sign-out.
- Temporary lock scoped to **email + device/IP**: 5 invalid attempts lock that pair for 15 minutes
  (expires automatically); IP/email rate limits and a distributed global brake (Upstash Redis) are
  enforced in production.
- Optional **Cloudflare Turnstile** anti-bot check on sign-up, password recovery and sign-in after
  repeated failures (`CAPTCHA_FAILED` when configured and missing/invalid).
- AES-256-GCM encryption for sensitive fields (such as notes).
- CSRF protection through `Origin` + `Sec-Fetch-Site` validation (`guardRequest`) and CSP with dynamic
  nonce in `src/middleware.ts` (no third-party OCR/PDF CDNs).
- Strict per-user scoping (`userId`) on every query and API route (anti-IDOR).
- **Local-only processing:** parsers, OCR and sanitization run in the browser; OCR assets are
  self-hosted under `/ocr/` and `pdf.js` runs locally with `isEvalSupported: false`.
- **Alerts:** a Dashboard banner and the **Recent security activity** card under Settings record
  sign-ins, failed attempts, password changes, 2FA changes and LGPD exports.
- **Visual privacy:** global **Privacy Bar** with Stealth Mode (`Ctrl+Shift+H` + auto-protection on
  tab/focus/inactivity), masking amounts across every panel, table, chart, tooltip, preview and
  report; Base 100 Index Mode, Privacy X-Ray and sanitized exports (CWE-1236/SVG). Stealth Mode is visual anti-shoulder-surfing protection and does not remove data from the RSC payload or in-memory state.
- **Shared session:** in-memory SWR cache is cleared on sign-out, sign-out all, account deletion and
  financial reset.

### 3.2 LGPD

You can export all your data and delete your account at any time in **Settings → Privacy and data
(LGPD) → Delete account** by entering your current password and the confirmation word shown in the
active language (`DELETE` in English, `EXCLUIR` in Portuguese). Deletion is immediate and cascades to
all linked records, ending every session. Logs are pseudonymized (IP stored only as a salted hash),
no banking credentials are requested and imported files never leave your device. Sensitive events
(sign-in, failed attempts, password reset/change, 2FA, recovery code regeneration, sign-out all,
financial reset and exports) are shown to you under **Recent security activity** without exposing the
raw IP address.

**Account anonymization and pseudonymization:** bank accounts are anonymized by design — you identify
them only by neutral labels (`Conta 01`, `Conta 02`...; `Account 01`, `Account 02` in English), and
**no bank name, acronym, COMPE/ISPB code, logo or brand color** is displayed in the UI, APIs, HTML/RSC,
errors, audit logs or exports. When a recognized statement allows matching the same account, the
server computes `HMAC-SHA256` with a server secret (`ACCOUNT_HASH_PEPPER`, ≥ 32 bytes, mandatory in
production) over your user identifier and a normalized key; only the opaque hash and key version are
stored. Plain SHA-256 of a bank code is never used. The ephemeral match token (profile + last 4 digits)
exists only in memory during the request and is never persisted or logged. Data minimization means the
server receives only clean rows and aggregated numeric metadata, never the raw document or banking
identifiers.

### 3.2.1 Privacy and session hardening (December 30, 2026)

- **LGPD export with step-up:** the full JSON is generated only by `POST /api/account/export`, requiring the current password in the request body (never in a URL), CSRF/Origin validation and a fail-closed rate limit of 5 attempts/15 min; `GET /api/account` returns only minimal profile metadata.
- **2FA with current password:** starting, enabling and disabling TOTP requires password confirmation; login rejects reuse of the same 30-second TOTP counter (anti-replay).
- **24-hour session and revocable logout:** JWT defaults to 24h (configurable via `SESSION_MAX_AGE_HOURS`); single logout revokes the `jti` in Upstash Redis (fail-closed in production) while `logout-all` increments `sessionVersion`.
- **Pseudonymized login lockout:** `LoginFailureLock` stores only a deterministic SHA-256 hash of the normalized email, with a 60-minute TTL and removal on account deletion.
- **Opt-in external AI:** Gemini smart-parse is disabled by default; it only runs with `SMART_PARSE_AI_ENABLED=true` AND `GEMINI_API_KEY`, sending sanitized text/rows only (up to 14,000 characters and 200 structured rows; endpoint accepts 32 KB / 500 rows).
- **Free-text fields and visual privacy:** do not enter full names, CPF, card, account or other personal data in investment names, categories, descriptions or notes; Stealth Mode is visual protection and `contentHash` is a deterministic SHA-256 of the local document used only for deduplication.

### 3.3 Recommended practices

- Use a unique password and a password manager.
- Enable 2FA right after sign-up and store the recovery codes offline.
- Review your transactions monthly and keep your data export up to date.
- Never share your session or recovery codes.

### 3.4 Resetting financial data

**Settings → Privacy and data (LGPD) → Reset financial data** removes transactions, debts, recurring
entries, import batches, merchant rules, investments and monthly snapshots. Your account, categories,
password, 2FA and audit logs are preserved. The action is irreversible and requires typing the
confirmation word shown in the active language (**ZERAR** in Portuguese, **RESET** in English),
together with your current password.

---

## 4. Checking account dashboard

Open **Dashboard** (`/dashboard`). The top period filter switches between **Current month**,
**Last month**, **Previous months** (month picker and day window) and synchronization tabs.

The top cards in the **Checking account** tab aggregate all active accounts:

1. **Consolidated balance (sum of accounts)** — sum of balances across all active accounts (`Σ balance`; green if positive, red if negative). In a retroactive month it shows the **Historical balance of the month** (consolidated balance accumulated per account up to the last day of that month) with its own badge.
2. **Total positive balances** — sum of positive-balance accounts only (`Σ balance` where `balance > 0`).
3. **Total overdraft used** — sum of negative balances per account (`Σ |balance|` where `balance < 0`). It **never** offsets another account’s positive balance to hide overdraft usage.
4. **Total overdraft limit** — sum of positive limits reported per account (`Σ limit` where `limit > 0`).
5. **Total available limit** — available credit calculated individually per account (`Σ max(0, limit + min(0, balance))`), with the total contracted limit in the subtext. A positive balance in an account without a limit does not offset another account’s negative balance.
6. **Total income** — income in the selected period; in a retroactive month it also shows month-over-month variation (MoM).
7. **Total expenses** — expenses settled in the period + **Receivable (Reimbursements)** in the footer; in a retroactive month it also shows MoM.
8. **Period result** — `Total income − Total expenses`, with MoM shown only when real previous-month history exists.

> **New in v1.9:** **every card is clickable** — click it (or focus it with `Tab` and press `Enter`/`Space`) to open a **lateral Drawer** with the detailed amount, the math proof and the breakdown by account or transaction. See section 4.7.

### 4.1 Period filters

- **Current month**, **Last month** and **Previous months** navigate the statement, card invoice and
  payslip of the selected competence.
- The **Days window** limits the bank statement by date range.
- The monthly history dialog shows which months have a statement, card invoice or payslip and the
  financial health indicator (Healthy / Attention / Critical).
- Viewing a retroactive period shows a banner with a shortcut **Back to Current month**; the URL
  keeps the selected period (`?month=YYYY-MM`).
- **Account filter (`?account=all|<id>`):** the **All accounts (Consolidated)** / `Conta 01` /
  `Conta 02`... selector in the filter bar restricts the **Checking account** tab, the top cards, the
  charts, the detailed table and the consolidated statement to the selected account. The URL stays in
  sync (`?account=all` for consolidated or `?account=<id>` for one account), and the filter is preserved
  when switching tabs and months. Archived accounts are excluded from the filter and totals.

### 4.2 Charts

- **Spending by category** donut chart uses each category's custom color and supports drill-down.
- **Income vs. expenses** chart shows monthly income (green), expenses (red) and work expenses.
- **Debt reduction curve** projects 36 months comparing the baseline scenario (red) with an
  accelerated scenario with an extra R$ 500/month (green).
- Tooltips are formatted in the active locale with semantic colors and explicit signs.

### 4.3 Detailed entries and outflows

The **Detailed entries and outflows** table lists date, description, category, type, reimbursement,
amount and actions. Use the source pills (**All**, **Checking Account (Statement)**, **Credit Card**,
**Reconciled Transfers**) and type/search filters. The footer shows total income, total expenses and
the net balance for the filtered set. Eligible bank outflows can be reconciled as a credit card
invoice payment (converted to a neutral `TRANSFER`).

### 4.4 Support blocks

- **Overdraft** card with used balance and estimated monthly interest.
- **Active contracts** with payoff balance and installment progress.
- **Latest payslip**, **Recurring expenses** with cut alerts and **Pending reimbursements** with the
  protected pocket balance.

### 4.5 Internal panels and drill-down

The dashboard tabs **Checking account**, **Credit card**, **Work expenses** and **Payslip** share the
same period selector. Selecting a category in the donut chart opens the category drill-down dialog.

### 4.6 Consolidated Statement by Account (Anonymized)

At the top of the **Checking account** tab (below the consolidated cards) the **“Consolidated
Statement by Account (Anonymized)”** card lists each active account only by its neutral label
(`Conta 01`, `Conta 02`...; `Account 01`, `Account 02` in English), **without any bank icon, logo or
brand color**. Columns:

| Column | What it shows |
| --- | --- |
| **Account** | Neutral label (`displayAlias`) — never a bank name/acronym/COMPE/ISPB. |
| **Cutoff date** | `lastStatementDate` of the latest statement imported for that account (or “No statement”). |
| **Checksum** | `Verified` (green) when `Opening balance + Credits − Debits ≈ Closing balance` of the account’s last statement (tolerance R$ 0.02) was validated; `Check` (amber) otherwise. |
| **Current balance** | Individual account balance (or historical individual balance in a retroactive month). |
| **Overdraft used** | `max(0, −balance)` of that account. |
| **Available limit** | `max(0, limit + min(0, balance))` of that account (0 when no limit is reported). |
| **% of liquidity / account debt** | For positive accounts, share of total positive balances; for negative accounts, share of total overdraft used. |

The fixed **CONSOLIDATED TOTAL** footer (`tfoot`) adds up the rows and matches the top cards cent by
cent (**Consolidated balance**, **Total overdraft used** and **Total available limit**).

- **Amber cutoff warning:** when active accounts have different cutoff dates (more than 3 days apart,
  different months, or an account without a statement yet), the card shows **“Balances have different
  statement cutoff dates — the sum combines positions from different dates”**. Check whether your
  statements are up to date before comparing the consolidated figure.
- **Account filter:** selecting a specific account in the `?account=<id>` filter shows only that row
  and the footer reflects its total; **All accounts (Consolidated)** restores the summed view.
- **Retroactive period:** when you select a previous month (`?month=YYYY-MM`), each account has its
  historical balance recalculated individually up to the end of that month; accounts without
  movement/statement up to the period are flagged **“No movement/statement up to this period”** and the
  card shows the retroactive-period note.
- **Export and privacy:** **Export CSV** creates an anonymized file (neutral labels and numbers only)
  protected against CSV formula injection (`CWE-1236`), and **Print / PDF** uses browser printing with
  no bank name. Both record `privacy.report_exported` in the audit trail (never storing financial values
  in the log). Values respect the global **Privacy Bar** and **Stealth Mode** (`Ctrl/Cmd+Shift+H`),
  which masks displayed amounts in the DOM, `aria-label` and `title`.
- **Privacy by design:** the statement, account APIs and HTML/RSC contain no bank name, acronym,
  COMPE/ISPB, logo, brand color, `profileId`, dedicated `adapterId` or fingerprint hash.

### 4.7 Indicator drill-down in the lateral Drawer

Every card in the **Checking account** tab (including the 8th **Period result** card) is a clickable
button with a discreet expand icon and the tip *“Click to see the breakdown”*. It opens a **lateral
Drawer** sliding from the right (520–580 px on desktop; full screen on mobile, respecting PWA safe
areas) while keeping the background visible:

- **Close and navigate:** close it with the **X** button, by clicking the overlay outside the panel or
  by pressing `Esc`; focus returns to the originating card. In the header, **Previous** and **Next**
  cycle through the 8 indicators without closing the panel (showing the position, e.g. `3 of 8`).
  `Enter`/`Space` on the card also opens it.
- **Shareable URL:** the open panel is reflected in `?detalhe=` (`saldo-consolidado`,
  `saldos-positivos`, `cheque-especial`, `entradas`, `saidas`, `limite-total`, `limite-disponivel`,
  `resultado-periodo`) without overwriting `?account=`, `?month=`, `?range=`, `?days=` or `?view=`;
  invalid values are ignored and a direct link opens the matching Drawer.
- **Consolidated balance (sum of accounts):** total, active account count and latest cutoff; math
  proof `Total Positive Balances + (− Total Overdraft Used) = Consolidated Balance`; per-account table
  with `Conta 01`, `Conta 02`..., cutoff date, Checksum (`Verified`/`Check`), balance,
  `LIQUIDITY`/`DEBT` classification and `%` share; amber banner when any account has **Checksum
  pending** (`Check`) and the different-cutoff-dates warning; action to **filter the dashboard by
  that account** (`?account=<id>`). Clicking an account name scrolls to the matching row in the
  **Consolidated Statement**, briefly highlights it and closes the Drawer only on mobile (it stays
  open on desktop).
- **Total positive balances:** sum of positive-balance accounts only (never offsetting another
  account's overdraft), proportional bars and a collapsible exclusions block (zero or negative
  accounts); when no account is positive it shows *“No account with a positive balance on the cutoff
  date”*.
- **Total overdraft used:** sum of negative balances per account with no cross-account offsetting,
  consolidated usage bar against the **Total overdraft limit**, per-account details with contracted
  limit, used amount, individual available limit (`max(0, limit + min(0, balance))`) and `%`/mini bar;
  block of accounts not using overdraft or without an informed limit; when none is using it, it shows
  *“No account using overdraft in this period”*. No interest or IOF rates are ever estimated.
- **Total income:** period/filter total, count, subtotals by account, proportional breakdown by
  category (preserving category colors) and by account, account and category filters, description
  search, date/amount sorting (asc/desc) and a table with date, description, account, category,
  payment method (Pix, Credit, Debit, Auto Debit, Boleto, TED/DOC, Payroll, Cash, Other), scope
  (`Personal`/`Work`), reconciliation badge and amount. Neutral transfers and refunds are never
  summed: they live in the **“Neutral transfers and refunds — excluded from total”** toggle with
  badges such as *“Transfer between your own accounts”*, *“Reconciled invoice”* and *“Manually
  adjusted type”*.
- **Total expenses:** total, **Receivable (reimbursements)** (pending work expenses) and **Net real
  cost**; tabs **All | Personal | Reimbursable | Receivable** combined with the same filters,
  summaries and sorting; table with status/scope (`Personal`, `Receivable`, `Reimbursed`, `Rejected`),
  reconciliation badge and the same neutral toggle.
- **Total overdraft limit** and **Total available limit:** per-account table with contracted limit,
  used amount and available limit, `%` share and the exclusion of accounts without an informed limit
  (the individual available-limit formula is shown).
- **Period result:** proof `Income − Expenses = Result`, breakdown with shortcuts to open the
  Income/Expenses Drawers and previous-month comparison only when real history exists; otherwise it
  states there is no history to compare.
- **Export CSV:** the footer button records `privacy.report_exported` in the audit trail (never
  financial values in the log) and downloads a CSV protected against CSV formula injection
  (`CWE-1236`) with neutral labels only, no bank name/COMPE/ISPB/fingerprint.
- **Stealth Mode (`Ctrl/Cmd+Shift+H`):** across the whole Drawer — amounts, subtotals, percentages,
  bars, `aria-label` and `title` — no BRL amount or real percentage remains in the DOM, while titles,
  tips and tooltips stay readable.
- **States:** the body shows a skeleton (`aria-busy`) when switching indicators, clear empty states
  (for example, no transactions found with the current filters) and, on rendering or export failure,
  a message with **Try again**.

---

## 5. Transactions

Open **Transactions** (`/transacoes`). The screen has three tabs: **Transactions**, **Categories** and
bulk actions.

### 5.1 Creating a transaction

1. Click **New transaction**.
2. Choose the type: **Expense (Outflow)**, **Income (Inflow)**, **Refund / reimbursement received** or
   **Transfer**.
3. Enter date, description, amount, optional merchant, category, payment method, installment (for
   expenses), **Scope** (**Personal | Work** segmented control) and optional encrypted notes.
4. The category list is filtered to match the type (income categories for inflows, expense categories
   for outflows/refunds/transfers). You can create a new category directly from the dialog.
5. **Scope behavior:** visible for Income, Expense and Refund; disabled with **N/A** for Transfer.
   Contextual tooltips explain that for **Expense**, Personal goes into your budget while Work is
   marked as reimbursable under Work expenses as Pending; for **Income**, Personal is salary/own income
   while Work is a corporate refund/work income (the dialog suggests the **Corporate Refunds**
   `reembolsos` category to link it to pending expenses); Refunds inherit the scope of the purchase.
6. Amounts are validated as greater than zero. Nothing is shared with banks.
7. If a transaction with the **same date, same amount and same anonymized account** (or no
   account/legacy) already exists, the app does **not** save silently: it opens the amber
   **“Possible duplicate expense”** warning (or “Possible duplicate transaction” for other types)
   with **Do not launch** (default) and **Launch anyway**. See section 23.

### 5.2 Editing and deleting

When you change **date, amount, account or type** of a transaction, the app rechecks duplicates and
may show the same warning before saving (with **“Do not warn again for this pair”**). Edits that keep
those fields unchanged (for example, category only) do not trigger the warning.

Use the pencil or trash icons on each row. Deleting opens a confirmation modal and cannot be undone.
If the entry is a **Work expense already marked Received** (credited to the pocket), the modal shows a
specific warning and a **Delete and reverse from pocket** confirmation: confirming deletes the entry
and debits the amount from the pocket atomically (`max(0, balance - amount)`, never negative),
recording the deletion and reversed amount in the audit log. Cancelling changes nothing. The deletion
is conditional, preventing double reversals under concurrent requests. Calling the API without
`confirmReversePocket=true` returns `409 CONFIRM_REVERSE_POCKET_REQUIRED`.

The reimbursement badge can be confirmed as received directly from the table. If an edit changes a
received **Work** expense to **Personal** (or changes its type), the app opens the **“Reverse from
Refund Pocket?”** confirmation before saving: confirming reverses the amount atomically from the
protected pocket (`max(0, balance - amount)`, never negative), clears `isReimbursable`/reimbursement
status and records an audit log entry. Imported entries can also be corrected manually; when the
amount is changed, the entry displays the **“Manually adjusted amount”** badge (see section 5.7).

### 5.3 Categories

The **Categories** tab manages income and expense categories:

- The 13 default categories are protected and cannot be deleted; deletion of custom categories moves
  linked transactions and merchant rules to **Other Income** (income) or **Other** (expenses).
- Default categories display translated names in English while keeping the original name stored in
  the database; custom categories always keep the user-defined name.
- Each category has a color, optional keywords and an automatic classification rule used in future
  imports.

### 5.4 Bulk category change

Select multiple transactions with the checkboxes. The floating bar allows changing the category of
all selected transactions at once and optionally memorizing merchant rules.

### 5.5 Personal vs. Work scope (income and expenses)

Scope is unified for **income (`INCOME`)** and **expenses (`EXPENSE`/`REFUND`)**, preserving the
reimbursement flow (`view=work`), the protected `RefundPocket` and the `MerchantRule` override:

| Type | Personal | Work |
| --- | --- | --- |
| **Expense (`EXPENSE`)** | Goes into the personal budget; not reimbursable; status `NONE`. | Reimbursable; status **Pending** (or preserves Received/Rejected); enters **Work expenses** (`/dashboard?view=work`) and reimbursement CSV/PDF reports. |
| **Income (`INCOME`)** | Salary/own income; not reimbursable. | Work income / corporate refund; **never** a pending expense; prioritized as a candidate in **Link Received Reimbursement** (except `PAYROLL`). |
| **Refund (`REFUND`)** | Inherits the personal scope without pending status. | Inherits the work scope without polluting the personal budget. |
| **Transfer (`TRANSFER`)** | Locked neutral scope (**N/A**, disabled). | Locked neutral scope (**N/A**, disabled) — never distorts personal or corporate totals. |

- **Transactions (`/transacoes`):** the **Scope** column provides the inline **Personal | Work** toggle
  with optimistic update (`PATCH /api/transactions/[id]`). After toggling, the quick toast offers
  **Memorize rule for this merchant** (`memorizeScopeRule: true`) and **Apply to matching entries (N)**
  (`PATCH /api/transactions/bulk-scope`). Quick filters **All | Personal | Work** combine with type,
  category, period and search, and a compact summary of the filtered list shows, with `AmountValue`:
  **Personal Income**, **Work Income / Refunds**, **Personal Expenses** and **Work Expenses /
  Reimbursable** (including pending work amounts).
- **Bulk selection:** the floating bar keeps *Change category* and adds **Mark as: Personal | Work**
  with the **Memorize rules for the merchants** checkbox. Selected Transfers are ignored; when a batch
  contains a received work expense, the app asks for confirmation and reverses the pocket atomically
  (`max(0, balance - totalReversed)`) before applying Personal scope. The same atomic reversal applies
  to a single `PATCH /api/transactions/[id]`, which requires `confirmReversePocket: true` and returns
  `409 CONFIRM_REVERSE_POCKET_REQUIRED` without it; all mutations record non-sensitive `AuditLog`
  metadata and call `revalidateFinancialPaths()`.
- **MerchantRule override:** memorizing scope writes `reimbursable: true` for Work and an explicit
  `reimbursable: false` override for Personal, so a merchant marked Personal never turns Work again
  through the automatic heuristic.
- **Automatic rule:** see the single deterministic priority rule in section 6.11.

### 5.6 Changing a transaction type (Income, Expense, Refund and Transfer)

In the **Transactions** (`/transacoes`) edit modal, the **Transaction type** field lets you change any
transaction — manual or imported — between **Income** (`INCOME`), **Expense** (`EXPENSE`), **Refund**
(`REFUND`) and **Transfer** (`TRANSFER`) safely and consistently:

- **Automatic compatible category:** when switching between flows (for example, Expense → Income),
  the app updates the category list and pre-selects the correct fallback — **Other Income** for
  Income or **Other** for Expense/Refund — showing immediate feedback with the applied category. If
  you explicitly pick an incompatible category and save, the server rejects it with a clear `422`
  message and no change. Switching Expense ↔ Refund keeps the compatible category.
- **Scope and reimbursement:** **Transfer** is always neutral (Personal/N/A), **Income** never becomes
  a pending reimbursement and a Work **Expense** assumes **Pending** by default. If you change the
  type of a Work expense already **Received**, the app shows the amber **“Reverse from Refund Pocket?”**
  alert before saving; confirming reverses the amount atomically from the protected pocket
  (`max(0, balance - amount)`, never negative).
- **Automatically reconciled transactions:** if the entry is linked to a reconciliation — **transfer
  between your own accounts**, **reconciled card invoice** (invoice payment) or **advance / salary
  reconciled** (payslip) — the modal explains why it is linked. When you choose another type, the
  button changes to **“Unlink and change type”** and an explicit confirmation modal is shown. On
  confirm, the link is removed atomically; for a transfer between your own accounts, the opposite leg
  is also unlinked and restored with the matching opposite type (for example, if the edited leg becomes
  Income, the opposite becomes Expense) and a compatible category (automatic fallback if needed), with
  no orphan records. To leave it unchanged, keep the current type or cancel.
- **Protection against automatic reversions:** whenever you change the type, the transaction receives
  the discreet **“Manually adjusted type”** badge and is respected by automatic reconciliations (future
  imports will not convert it back to Transfer) and by the assisted diff replacement. Only the
  explicit reconcile-again action can reconvert it.
- **Colors and language:** the amount immediately updates its semantic color — green for Income/Refund,
  red for Expense and blue for Transfer —, Dashboard and Monthly Evolution are recalculated, and
  **Stealth Mode** (`Ctrl/Cmd+Shift+H`) keeps masking amounts. Labels and error messages (including
  `400`, `409` and network failures) follow the active language (Portuguese or English).

### 5.7 Manually correcting an imported transaction amount

If an imported transaction was saved with a wrong amount (for example, a file reading error), open
its edit modal in **Transactions** (`/transacoes`) and type the correct value. The app clearly
distinguishes the original document value from the value corrected by you:

- **Alert before saving:** when you change the **Amount** field of an imported transaction, the modal
  shows an amber alert warning that, on save, the new amount will be marked as a **manually adjusted
  amount** rather than imported from the document.
- **Persistent indicator:** after saving, the entry receives the **“Manually adjusted amount”** badge
  in the Transactions list, Dashboard table, drill-down and duplicate review. When you reopen the edit
  modal, the badge appears at the top together with an alert reminding you that the amount does not
  match the value originally imported from the document.
- **Automatic recalculation:** Dashboard, Monthly Evolution and the month snapshots are recalculated
  immediately with the corrected amount; if you also move the date to another month, the original
  month stops counting that entry.
- **Protections:** editing other fields (such as description or category) does not remove the badge.
  The indicator is cleared only when you explicitly unmark it through the API without changing the
  amount, or when a re-import/assisted replacement brings a document amount **different** from the
  current one (in that case the document value prevails). If the re-imported document has the exact
  same amount already saved, the badge is preserved. **Manual** transactions (created by you, not
  imported) never receive this badge.
- **API:** the `manualAmountOverride` (`true`/`false`) parameter can be sent in
  `PATCH /api/transactions/[id]`; changing `amount` of an imported transaction already marks the
  indicator automatically and a `manualAmountOverride: false` sent along cannot suppress that mark.
- **Privacy:** the audit log records only flags (`amountChanged` and `manualAmountOverride`), never
  the amount or description of the transaction.

> **Correcting before import:** you can also fix the amount and type directly in the sanitized preview
> under `/importar` before submitting. The entry is imported with the **“Manually adjusted amount”**
> and/or **“Manually adjusted type”** badges — see section 6.17.

---

## 6. Statement and document import

Open **Import statement** (`/importar`). Reading and sanitization happen **100% in your browser**;
the original file is never sent or stored.

### 6.1 Document types

- **Bank statement** — balances, overdraft limit/usage (when reported), Pix, auto debits, insurance, subscriptions, interest, IOF. Automatically recognizes Itaú Uniclass, CAIXA “Extrato por período” and statements from the main Brazilian banks.
- **Payroll / payslip** — earnings and deductions with legal basis, INSS/IRRF, advance, payroll
  loans, informative FGTS, period vs. payment date, real net income.
- **Credit card invoice** — one-time purchases, installments XX/YY, committed future balance and
  refunds offset against the matching purchase.
- **Vehicle financing** and **Real estate financing** — PRICE/SAC, installment, CET, paid
  installments, cash vs. on-time balance and payoff savings.
- **Other expenses and bills** — utility bills, bank slips and receipts automatically categorized.

### 6.2 Supported formats

CSV, TSV, OFX, PDF (text or scanned with local OCR), XLSX, XLS, XLSM, XLSB, ODS, PNG, JPG and WebP,
up to 8 MB. CSV/TSV use robust delimiter detection (`;`, TAB, `,`, `|`). Text PDFs use spatial
reconstruction (including 7-column statement tables: Data Mov., Nr. Doc, Histórico/Complemento,
Favorecido, CPF/CNPJ, Valor, Saldo), support up to 60 pages; local OCR has a configurable page limit
(default 12).
Server-side limits: import payloads up to **2 MB** and **5,000 rows** per batch (larger batches return
`PAYLOAD_TOO_LARGE`); the smart classifier accepts up to **32 KB** of text and 500 rows. Text PDFs are
reconstructed geometrically: fragments are joined by their real horizontal gap (kerning inside the same
word/number is concatenated: `14` + `5,91` → `145,91`, `15` + `,33` → `15,33`, `1.234` + `,56` →
`1.234,56`, `04` + `/09` → `04/09`), while word/column gaps become one space; accidental spaced dates
such as `04 /09` are normalized, and long left-column descriptions never leak into right-column rows.

### 6.3 Local reading and OCR

The parser reconstructs text layout locally using pdf.js, SheetJS 0.20.3 and tesseract.js. The file
name is never sent. Progress is shown in the browser. Bank statements are handled by a **4-layer
engine**: dedicated adapters (Itaú Uniclass and CAIXA “Extrato por período”), a declarative catalog of
Brazilian bank profiles (keywords, COMPE/ISPB), a universal structural heuristic fallback (text
PDF/OCR, CSV/TSV, Excel/ODS and OFX) and sanitized smart-parse + assisted manual mapping — see
section 6.12. The preview shows only neutral per-layer labels — **Statement recognized (dedicated
standard)**, **Statement recognized (profile)**, **Bank statement (generic)** or **Manual mapping** —
plus confidence (%), layer (1–4) and the **balance seal** (`Opening balance + Credits − Debits =
Closing balance`, tolerance R$ 0.02: reconciled, mismatch warning, or not verifiable). For CAIXA
statements, each entry is also checked against the printed running balance line by line: a value
without a decimal comma (e.g. `538 D`) is corrected only when its digits match the exact implied
movement in cents (`R$ 5.38`); any mismatch that cannot be safely repaired leaves the seal as a
mismatch and shows a warning. The **Statement layout (local detection)** selector lets you force
**Automatic (by confidence)**, **Bank statement (generic)** or **Manual mapping**. No bank name,
acronym, COMPE/ISPB code, logo or brand color appears in the DOM, warnings, errors or payload; the
original file name is not displayed either (only “Local file selected · N KB”). Values are parsed
in integer cents by a single source that rejects internal whitespace and malformed formats; `SALDO
ANTERIOR` may appear on a separate line (`#PESSOAL` / `R$ 87.51 C`).

Scanned PDFs are rendered at high resolution (scale 5, white background) before local OCR to preserve
decimal punctuation, `C/D` suffixes and columns of small-font statements; the CAIXA parser also
tolerates minor OCR noise such as timestamps without `:` or `—` separators between columns. OCR is
**self-hosted**: the worker, WASM core and trained `por`/`eng` models are loaded exclusively
from `/ocr/` on the application's own origin, with SHA-256 integrity pinned at build time
(`npm run ocr:vendor`). No third-party CDN is contacted at runtime; the browser downloads the models
only from the app itself (the first run may take a few extra seconds). `pdf.js` also uses a local
worker with `isEvalSupported: false`.

### 6.4 Sanitization

Before any request, the redaction engine removes full **and partially masked** CPF/CNPJ
(`***.123.456***`, `***.123.456-**`, `###.123.456-##`, `XXX.123.456-XX`, `**.***.***/0001-**`,
`XX.XXX.XXX/0001-XX`), branch/account numbers — including CAIXA/multibank accounts after account
labels (`DDDD/DDDD.DDDDDDDDDDDD-D` and `DDDD.DDD.DDDDDDDDDD-D`) — card, IBAN, Pix keys, phone, email,
address, PIS, registration and contract identifiers, as well as third-party names detected as the
holder. The holder’s full name and **truncated variants** (prefix of 2+ significant tokens, ignoring
accents, case and prepositions) are also removed. In CAIXA statements, the clean description comes
only from Histórico/Complemento (never CPF/CNPJ or individual names); a corporate Favorecido name is
kept only when it is clearly a legal entity. Institutional footers (Alô CAIXA, SAC, Ouvidoria) and
short internal document codes (`Nr. Doc`) are discarded locally. The sanitized preview shows how many
sensitive items were masked and which redactions were applied.

### 6.5 Five-step flow

1. Select the document type and file.
2. Review the automatic suggestion and sanitized preview (batches are limited to 5,000 rows and 2 MB;
   split larger files). For bank statements, check the neutral layout/confidence/layer badge, the
   balance seal and formula, the **mandatory anonymized account selector** (see step 2.1 below), the
   **Review needed** flag for same-holder transfers (`TRANSFER` entries are neutral and never inflate
   income/expenses) and, if needed, choose the neutral layout option or apply the **Assisted manual
   mapping** card.
   1. **Account selection (`BANK_STATEMENT`):** if the ephemeral token (profile + last 4 digits) matches
      an active account through `HMAC-SHA256`, the wizard pre-selects that account (e.g. `Conta 01`)
      and lets you switch it. When there is no reliable match (another account, generic layout,
      smart-parse/manual mapping or missing suffix), the submit button stays disabled until you choose
      **Link to existing account (Conta 01...)** or **Create new anonymized account (Conta 02...)**.
      A clear notice shows the selected label: *“This statement will update only the balance of
      Conta 01.”* (or *“A new anonymized account (Conta 02) will be created; this statement will update
      only its balance.”*). Accounts use neutral labels only; no bank name, code or brand is displayed
      or stored.
3. Adjust categories and scope. The **Scope** column shows the `<ScopeToggle />` (Personal | Work)
   together with the `<ScopeReasonBadge />` (*Memorized rule*, *Outside metro region*, *Rideshare /
   apps*, *Category* or *Manual*), with `TRANSFER` locked as **N/A**. Changing a row scope opens a local
   notice with **Apply to matching entries (N)** and **Memorize rule for this merchant**
   (`POST /api/merchant-rules`); category changes keep **Apply to matching entries** and **Memorize for
   this merchant**.
4. Filter and batch-review above the table: chips **All | Personal | Work | Review needed** — *Review
   needed* highlights ambiguous items (rideshare/apps, fuel, meals, travel/hotel or non-payroll Pix/TED
   credits without a memorized rule) — and the selector **Set scope for filtered rows: Personal | Work**
   applies the scope to the visible rows. The **Live summary** bar updates on every click with
   `AmountValue` (Personal/Work Income and Personal/Work Expenses), and the privacy badge shows what was
   removed. After processing (and account selection for statements), the **Check against already
   imported entries** card shows the status and side-by-side differences — see section 6.16. In the
   table itself you can edit each row's amount and type, follow the invoice **closing proof**, review
   **ignored lines** and acknowledge divergences — see section 6.17.
5. Confirm and send only the sanitized payload (with `scope` per row; no file name, PII or free text).
   Submission stays disabled while there is an unresolved fragmented-amount alert, a typing error, a
   suspicious ignored line or a closing divergence without conscious confirmation (section 6.17).
   When there are non-payroll `INCOME` `PROFESSIONAL` credits and pending expenses, the final summary
   shows the **Link Received Reimbursements** button → `/dashboard?view=work`.
6. Optionally save financing contracts identified in the document.

### 6.6 What is removed

The payload never contains file names, account numbers, CPF/CNPJ, card, address, PIS, registration,
contract numbers or raw document text. Only date, clean description, amount, type, installment,
category, flags and aggregated numeric metadata are sent.

### 6.7 Aggregated metadata

Bank, payslip, credit card, financing and other-expense metadata are extracted locally and sent
only as numeric aggregates (balances, limits, totals, rates, CET, installments, FGTS, bases). For bank
statements, `metadata.bank` also accepts only closed optional fields (`accountId` — the opaque ID of the
anonymized account —, `balanceVerified`, `openingBalance` and `parserLayer` with the closed values
`DEDICATED`, `PROFILE`, `GENERIC`, `SMART_PARSE` or `MANUAL`, besides the numeric totals) — never file
name, holder, account, CPF/CNPJ, free text, `bankCode`, `profileId`, `adapterId` or bank name. The
contract is strict (Zod `.strict()`), with no PII. The batch also stores `scopeSummary` with numeric
counters/values only (`personalCount`, `professionalCount`, `personalExpenseTotal`,
`professionalExpenseTotal`, `professionalIncomeTotal`), recomputed on the server; strict Zod `.strict()`
schemas reject extra fields and PII/free text in `ImportBatch.metadata`. Legacy batches that still
contain `bankCode`/`profileId`/`adapterId` are automatically redacted on read/export and can be cleaned
idempotently in the database with `npm run import:clean-metadata`, preserving `balanceVerified` and
`openingBalance`.

### 6.8 Contracts and debts

For financing documents, an optional card lets you create a new debt or update an existing contract
when the document reports the present payoff balance. This feeds the Dashboard, the N1–N4 debt
classifier and the Advisor report.

### 6.9 Anti-duplication reconciliation

The importer detects card invoice payments and loan installments already registered, converting
duplicates into neutral `TRANSFER` entries so expenses are not counted twice. Salary TEDs reconciled
with the payslip advance are also neutral transfers.

### 6.10 Deduplication and already-imported document detection

A SHA-256 fingerprint (`cleanFingerprint`) over the sanitized payload prevents importing the same
transaction twice. It is independent of the interface language. In addition, the app computes a
SHA-256 hash of the file content **in your browser** (`contentHash`) — the file and the file name are
never sent. `contentHash` is a deterministic SHA-256 of the local document used only for deduplication (not salted and not encryption). When you re-import a document, the wizard compares the hash and the entries with what was
already imported and shows one of three statuses: **New document**, **Identical document already
imported on [date]** or **Already imported with differences**. Re-importing an identical document
never duplicates anything and the submit button stays disabled. See section 6.16 to review differences
and replace entries safely.

**Additional duplicate protection (v1.10).** Even when the hash/fingerprint does not match (for
example, a legacy batch without `contentHash`, a slightly different description, or the same statement
re-imported into a **new account**), the wizard flags suspect rows by **date + amount +
institution/account** — including duplicates **inside the same file** and legacy transactions **with
no account**. Those rows appear in the **“Possible duplicate transaction”** banner with **Do not
launch** as the default action; to import them anyway, choose **Launch anyway** on the row (or use
**Discard all exact duplicates** to keep the safe default). See section 23.

### 6.11 Automatic categorization and reimbursement

Categories and merchant rules are learned from clean descriptions. Scope and automatic reimbursement
use the single deterministic rule `inferScopeWithReason` with this priority order:
1. User `MerchantRule` — honors `reimbursable: true` and the explicit `reimbursable: false` override (a merchant marked Personal never turns Work again), with type isolation (outflow rules ignored for `INCOME` and vice versa); reason `merchant_rule`.
2. Mobility/apps — Uber, 99, 99app, taxi, Cabify and InDrive (`deslocamento-uber` or description) → `PROFESSIONAL` with reason `rideshare_policy`, even inside the metropolitan region.
3. Travel outside the RMSP — lodging, fuel, tolls, meals and travel services (hotel, inn, gas station, restaurant, ticket, airline, parking, etc.) outside the São Paulo Metropolitan Region → `PROFESSIONAL` with reason `travel_outside_rmsp`.
4. Category (`INCOME`) — `reembolsos` category or compatible corporate credit (not `PAYROLL`) → `PROFESSIONAL` suggestion with reason `category_default` and `isReimbursable: false`.
5. Fallback → `PERSONAL` (`category_default`).
`TRANSFER` is always neutral (`PERSONAL`, `isReimbursable: false`); `REFUND` inherits the scope without pending status.
The import server re-applies these per-type rules (`INCOME`, `EXPENSE`, `REFUND`, `TRANSFER`) row by
row and stores only aggregated numeric counters in `ImportBatch.metadata.scopeSummary`.

### 6.12 Multi-institution recognition and 4-layer architecture

The app classifies the document type automatically (statement, invoice, payslip, financing or other
expenses) using a local heuristic. External AI is opt-in and disabled by default: it requires `SMART_PARSE_AI_ENABLED=true` **and** `GEMINI_API_KEY`;
when both are present, classification may use Gemini with structured output (up to 14,000 characters and 200 rows). In both cases only sanitized text is sent to the server.

For **bank statements**, the engine deterministically selects the adapter by confidence score across
four layers:

1. **Dedicated adapters (high precision):** **Itaú Uniclass** (legacy rules preserved for balance,
   account/overdraft limit, scheduled entries, charges/IOF, insurance, subscriptions and auto debits)
   and **CAIXA — “Extrato por período”** (Cliente/Conta/Data/Mês/Período header, “Lançamentos do
   dia”/“Lançamentos” sections, normalized reverse order, “SALDO DIA”, `#PESSOAL`, 7 columns, flexible
   timestamps, C/D suffixes with or without `R$`, multi-page/footers, OCR or text PDF/CSV).
2. **Declarative bank profiles:** Banco do Brasil (001), Santander (033), Banrisul (041), Banco Inter
   (077), CAIXA (104), BTG Pactual (208), Bradesco/Next (237), Nubank (260), PagBank (290), Mercado Pago
   (323), C6 Bank (336), Itaú/Iti (341), PicPay (380), Cora (403), Safra (422), Sicredi (748) and Sicoob
   (756), plus COMPE (3 digits), ISPB (8 digits) or OFX `<BANKID>` detection.
3. **Universal heuristic fallback:** any bank/layout in PDF (1–2 columns or OCR), CSV/TSV, Excel/ODS
   and OFX, merging broken descriptions, auto-detecting ascending/descending order, filtering
   balance/noise lines and emitting low-confidence warnings — never failing silently.
4. **Assistant + manual mapping:** when layer 3 confidence is low (< 55%) and `SMART_PARSE_AI_ENABLED=true` + `GEMINI_API_KEY` are
   configured, a compact sanitized sample (≤ 80 lines / 30,000 characters, within the 32 KB / 500-row endpoint limit) may be sent to smart-parse; AI input is capped at 14,000 characters and 200 rows; without opt-in or
   on AI failure, the heuristic fallback is kept immediately. For ambiguous tabular files (CSV/TSV/Excel/ODS), the **Assisted
   manual mapping** card lets you choose the Date, Description, Amount (or Credit/Debit) columns, an
   optional D/C Type column, the first data row and invert the sign — all in the browser.

**CAIXA same-holder and privacy rules:** holder comparison (full name, 2+ significant token prefix for
a truncated Favorecido, or compatible masked CPF) happens 100% in the browser. Pix/TED/DOC transfers
between accounts of the same holder become neutral **TRANSFER** entries flagged **“Review needed:
transfer between accounts of the same holder”** (also highlighted by the **Review needed** filter) so
they never inflate income/expenses. `DEBITO PRESTACAO HAB` and related entries are treated as **Auto
debit** and can be reconciled with an existing real-estate (`REAL_ESTATE`) debt. Descriptions use only
Histórico/Complemento (never CPF/CNPJ or individual names); a corporate Favorecido name is preserved
only when clearly a legal entity.

**Multi-account anonymization and overdraft limit:** you can keep several bank accounts under the same
user, each identified only by a neutral label generated sequentially on the server (`Conta 01`,
`Conta 02`, `Conta 03`...; `Account 01`, `Account 02` in English), editable with validation that blocks
bank names/terms, CPF/CNPJ, formulas/URLs and long digit sequences. The import wizard always requires an
explicit choice of target account: when the ephemeral token (profile + last 4 digits, memory only)
matches an active account via `HMAC-SHA256`, that account is pre-selected and can be changed;
otherwise you choose **Link to existing account (Conta 01...)** or **Create new anonymized account
(Conta 02...)**, with the notice *“This statement will update only the balance of Conta 01/02...”*.
The ephemeral token is never persisted or logged; only the opaque HMAC hash and key version
(`ACCOUNT_HASH_PEPPER` ≥ 32 bytes, mandatory in production) are stored. **No bank name, acronym,
COMPE/ISPB code, logo or color** is stored, shown in DOM/RSC/API/errors/audit or exported. When a
statement does not report an overdraft limit (e.g., CAIXA and digital banks), the limit already stored
on that account is preserved; it is only overwritten when the document reports an explicit positive
limit. Accounts can be archived (`isActive=false`) without deleting history, leaving the consolidated
totals and filter until reactivated.

### 6.13 Automatic dashboard synchronization

After import, the debts, recurring expenses, refund pocket, card statements, payslips and merchant
rules are synchronized automatically. For bank statements, **only the selected target account** is
updated (closing balance, opening balance, cutoff date and checksum result) and `overdraftLimit` is
only overwritten when the statement reports an explicit positive limit — statements without a limit
(such as CAIXA and digital banks) preserve the existing limit. If the imported statement has an older
cutoff date than the one already saved for that account (retroactive import), the current balance,
opening balance, cutoff date and checksum are **not** overwritten: transactions are stored and
historical snapshots are recalculated. Finally, `reconcileCrossAccountTransfers` pairs `PIX`/`TED_DOC`
transfers between your own accounts: an `EXPENSE` on account A and an `INCOME` on account B ≠ A with
**exact value (R$ 0.00 tolerance)** and date within **±1 day** are matched only when unambiguous; both
legs become `TRANSFER` with the same `transferGroupId`, receive the **“Transfer between own accounts”**
badge and stop inflating income/expenses, while monthly snapshots are rebuilt. Conversion only happens
between **distinct** identified own accounts (two transactions in the same account or without an
account are never paired — so an inflow and an outflow PIX with the same amount and date in the same
statement, such as R$ 2,000.00 on 12/07, remain Income and Expense). If more than one candidate is
possible, nothing is converted. If you manually change the type of a transaction (section 5.6), imports
and automatic reconciliations will not revert it; only the explicit reconcile-again action can
reconvert it.

### 6.14 Detailed payslip (definitive vs. provisional)

A provisional payslip is replaced automatically when the definitive statement for the same period
and type is imported, without duplicating entries. The detailed preview shows earnings, effective
deductions, biweekly advance as a neutral transfer, net received, FGTS and bases, payroll loan
contracts and legal explanations in the active language.

### 6.15 Automatic payment method

The payment method is inferred from the document type and description (Pix, credit card, debit card,
auto debit, bank slip/boleto, TED/DOC, payroll, cash or other) and can be adjusted manually.

### 6.16 Reviewing differences and assisted replacement

After the file is processed locally (and, for bank statements, after you choose the target account),
the wizard checks already imported entries **without saving anything** and shows a review card:

- **Status banner and counters** — *New document*, *Identical document already imported on [date]* or
  *Already imported with differences*, followed by `X new · Y identical (ignored) · Z with
  differences`. Identical entries are ignored automatically.
- **100% identical** — when every entry already exists and there is no metadata difference, the app
  shows *“100% of entries are identical to already imported ones”* with a **Back to Dashboard** link
  and keeps the submit button disabled. No duplication is created.
- **“Review found differences” panel** — for each entry with a difference, the panel shows a
  side-by-side **Current in the system × New in the file** comparison (date, amount, clean
  description, installments, payment method or financing contract fields), the change (delta) and
  badges when there is **manual curation preserved**, **linked reconciliation preserved**, **manually
  adjusted amount**, **protected pocket impact** or a **blocked provisional** payslip. Choose per row:
  - **Keep current** (safe default) — preserves the entry already stored in the system;
  - **Replace** — updates date, amount, description, installments and payment method while keeping the
    category, merchant rule, scope, reimbursement status and reconciliation links you had already
    adjusted. If the document amount differs from the current amount, the “Manually adjusted amount”
    badge is removed and the document amount prevails; if the amount does not change, the badge is
    preserved;
  - **Import as new** — adds the entry from the file without changing the existing one.
  Use **Keep all current** or **Replace all** to apply the same decision to the batch.
- **Document header metadata alert** — when balances, overdraft limit, card totals/charges, payslip
  totals/bases/FGTS, financing contract data or other-expense totals differ from what is saved, the app
  shows the current and the new value and asks whether you want to update the metadata. Fields not
  reported in the document never overwrite the saved value (for example, a statement without an
  overdraft limit preserves the current limit). For bank statements, retroactive imports still do not
  change the current balance/cut-off date.
- **Protected pocket** — if you choose **Replace** on a work expense whose reimbursement was already
  received and the amount changes, the app requires ticking *“I confirm the protected pocket
  adjustment”* before submitting; the pocket balance is adjusted automatically (never negative).
- **Payslip** — a **provisional** statement never overwrites the **definitive** one for the same
  period (the replace button is disabled and a blocked badge is shown). When you import the
  **definitive** statement for a period that was provisional, it replaces the provisional one by
  default. If you replace a rubric while keeping the current metadata, the saved totals/bases are
  preserved.
- **Stealth Mode** — press `Ctrl+Shift+H` (or `Cmd+Shift+H` on Mac) to mask the current values, the new
  values and the changes in the panel, useful when reviewing on a shared screen.

> The comparison is a review only: nothing is saved until you click submit. *Keep current* choices
> preserve existing entries; only rows set to *Replace* or *Import as new* (and the metadata update, if
> accepted) change data.

### 6.17 Import integrity, inline editing and closing proof

Since the December 28, 2026 revision, the sanitized preview prevents silent reading errors in invoices
and documents and lets you correct amounts and types before submitting:

- **Fragmented amounts and Review needed:** geometric PDF reconstruction avoids splitting digits of the
  same word/number (e.g., `14` + `5,91` becomes `145,91`, not `5,91` with `14` left in the description).
  If a broken fragment remains (bad OCR, `15 ,33`, stray `,33`, residual `R$` or isolated digits next to
  the amount), the row is never accepted silently: a red **“Review — possible fragmented amount”** alert
  explains the exact reason and the row is placed under **Review needed** (the chip shows the live count,
  e.g., `Review needed (2)`). In **Credit card invoice**, every BRL purchase requires the decimal comma
  `,XX`; integer amounts are also flagged for review.
- **Ignored / unrecognized lines (N):** every dated line that could not become a transaction (date
  without amount, invalid amount, invalid date, incomplete line, limit exceeded or possible
  noise/balance) appears in an expandable card with the reason, date and a **locally sanitized** excerpt.
  This content lives only in browser memory and is never sent to the server. Recognized noise/balance
  lines do not block; suspicious discarded lines (or any dated line without/invalid amount) block
  submission on transaction documents until the conscious confirmation is checked.
- **Invoice closing proof:** for credit card invoices the app computes in exact cents (`BigInt`)
  `(expenses − refunds + declared charges) − declared invoice total`. A seal at the top of the preview
  shows:
  - **Invoice reconciled** (green) — zero difference (or up to R$ 0.01, the maximum IOF rounding
    tolerance), displaying Extracted total × Declared total;
  - **Divergence detected** (red) — displays Extracted total, Declared total and the **exact difference**
    (e.g., `Difference of R$ 140,33`);
  - **Invoice total not verifiable** (amber) — when the document has no recognizable total; the app never
    shows a misleading “clean data” seal in this case.
  Charges are included only when declared in the document (the total-minus-purchases residual is never
  turned into charges). The proof is recalculated in real time on every amount/type edit, restore or row
  change.
- **Editing the amount inline:** click the pencil icon in the row's **Amount** column. Type the new
  amount (`145,91`, `1.234,56`, `R$ 145,91` or `145.91`) and press `Enter` (or click confirm); `Escape`
  cancels. The sign always comes from **Type** — negative values, zero, empty input, internal spaces,
  ambiguous formats or values above R$ 1,000,000.00 are rejected with an inline message, and submission
  stays blocked while there is a typing error or an open edit. On confirming a value different from the
  original, the row shows the **“Manually changed amount”** badge, the detail
  `Original read: R$ 5.91 → Adjusted: R$ 145.91` and **“Restore original”** (which restores the read
  amount and any original alerts). A banner at the top and another next to the button warn:
  *“X transaction(s) had their amount manually adjusted during review. Check before confirming the
  import.”*
- **Editing the type inline:** the **Type** column is now a direct selector with **Income** (`+`),
  **Expense** (`−`), **Transfer** (`⇄`) and **Refund** (`↩`). Sign, semantic color
  (green/red/blue), summary and closing proof update immediately. **Category** lists only compatible
  categories; if the previous category becomes incompatible, the app automatically switches to
  **Other Income** (Income) or **Others** (Expense/Refund) and warns on the row itself. The row receives
  the **“Manually changed type”** badge and **“Restore original type”**. **Transfer** is neutral (never
  counted as a new purchase), **Refund** offsets purchases, and a manual type choice is never
  overwritten by automatic reconciliations (invoice payments, installments, etc.).
- **Fail-closed blocking and conscious confirmation:** the submit button stays disabled while there is
  an unreviewed suspect amount, a typing error, suspicious ignored lines or a closing divergence above
  R$ 0.01. For a divergence, you must tick **“I checked the divergent values and accept the import even
  with a difference of R$ X.XX”**; for suspicious ignored lines without divergence, an equivalent
  confirmation is shown. The checkbox is automatically cleared if the difference/status changes. Fixing
  the values until the proof becomes **Invoice reconciled** removes the confirmation requirement.
- **Stealth Mode:** with `Ctrl/Cmd+Shift+H` (or `Cmd+Shift+H` on Mac), all current/original amounts,
  differences, numeric warnings, ignored-line excerpts, format hints, the edit input and the closing
  proof are masked (`R$ ••••,••` / `(••••)`).
- **Persistence and privacy:** on submit, `manualAmountOverride` and `manualTypeOverride` (booleans) are
  sent in the strict payload, without raw PDF text, ignored lines, PII or local diagnostics; the server
  validates the amount format/ceiling and stores the flags in demo and PostgreSQL. In **Transactions**
  (`/transacoes`) and the **Dashboard**, the corrected amount and chosen type show the persistent
  **“Manually adjusted amount”** and/or **“Manually adjusted type”** badges. Audit records only anonymous
  counters (override counts and whether a divergence was consciously accepted), never amounts or
  descriptions.
- **Credit card invoices in PDF (December 30, 2026):** reading is 100% local (pdf.js and self-hosted
  OCR when needed), with a geometric read (Pass 1) and an automatic local re-read (Pass 2) when there
  is a divergence, a suspect amount or no recognized purchase; the preview shows which pass won. Actual
  charges (interest, late fee, IOF) are read only from the **“Charges billed on this invoice”** section
  — minimum payment/installment simulations are ignored —, posted as a separate expense with the
  **“Actual statement charge”** badge (*Insurance, Fees and Subscriptions* category) and can be
  unchecked in the selection column. The proof has **Level 1** (net purchases − refunds = Card
  purchases/current charges) and **Level 2** (financed balance + net purchases + actual charges =
  statement total), plus informational proofs for next invoices and limits. The **“Informative summary
  (does not affect monthly expenses)”** block and the card page show next invoices, other invoices,
  future total, limits and last payment/financed balance without ever adding those values to monthly
  expenses. Unchecking a row recalculates only the **Total to import**; the original document proof
  remains unchanged.

---

## 7. Corporate reimbursements

### 7.1 Concept

Work expenses (`Work` scope / `PROFESSIONAL`) are separated from the personal budget using the unified
**Personal vs. Work** scope: only `EXPENSE` `PROFESSIONAL` enters **Work expenses**; `INCOME`
`PROFESSIONAL` represents work income / corporate refund (never a pending expense) and is prioritized
as a linking candidate. When receipt is confirmed, the amount goes into the protected refund pocket
instead of being absorbed by the overdraft.

### 7.2 Protected pocket

The protected pocket balance is shown in **Refunds** (`/reembolsos`), on the Dashboard and in the Work
expenses panel. It is separate from the checking account. The credit is reversed atomically when a
received work expense is reclassified as personal: `max(0, balance - amount)`, never allowing an
inconsistent negative balance.

### 7.3 Flow

1. Mark the expense as **Work** (manually, in the import preview or automatically by rules) — it enters
   as **Pending**.
2. Confirm receipt individually or link an employer credit (Pix/TED) to one or more pending expenses
   under **Link Received Reimbursement**; non-payroll `INCOME` `PROFESSIONAL` credits are prioritized
   and labeled *Corporate refund candidate*. Only `EXPENSE` `PROFESSIONAL` appears in the Work expenses
   list.
3. The pocket is credited and the transactions are marked as received.
4. If the company rejects it, mark it as **Rejected**.
5. To reclassify a received expense as **Personal**, confirm **“Reverse from Refund Pocket?”**: the
   `PATCH` requires `confirmReversePocket: true`, reverses the pocket inside an atomic transaction,
   clears `isReimbursable`/reimbursement status, records an audit log entry and revalidates the panels.
   The same applies to the bulk **Mark as: Personal** action in the floating bar of `/transacoes`
   (`PATCH /api/transactions/bulk-scope`, with summed reversal `max(0, balance - total)`); without
   confirmation the API returns `409 CONFIRM_REVERSE_POCKET_REQUIRED` and performs no partial update.

### 7.4 Manual pocket adjustment

Use **Adjust pocket balance** in **Refunds** to reconcile amounts received outside the app. The
balance is validated and saved in the protected pocket.

---

## 8. Exchange and indicators

### 8.1 Quotes

The **Exchange** screen (`/cambio`) shows USD/BRL and EUR/BRL bid and ask quotes from AwesomeAPI,
refreshed every 30 seconds, with variation and update time.

### 8.2 Calculator

Convert between BRL, USD and EUR using bid/ask rates, swap currencies, and use quick amount buttons.
Conversion uses the live rates and does not modify your accounting data (which remains in BRL).

### 8.3 Indicators

Selic and CDI are loaded from the official Central Bank of Brazil (SGS/BCB) API, with local fallback
when unavailable. The investment engine uses these indicators to compare net fixed-income yield with
the effective cost of your debts.

---

## 9. Investments

The **Investments** screen (`/investments`) recommends a dynamic 3-phase strategy:

### Phase 1 — Emergency reserve

Pay off any debt costing more than net CDI and build a minimum daily-liquidity cushion.

### Phase 2 — Emergency reserve consolidation

Build 3 to 6 months of expenses in daily liquidity before taking market risk.

### Phase 3 — Wealth building

Diversify with inflation protection, income-tax exemption and long-term growth.

### Product comparison

The screen compares effective debt cost (overdraft, payroll loan, net CDI) and lists suggested
products with liquidity, risk, estimated monthly/annual yield and tax notes.

### My positions

Add, update or remove investment positions (name, type, contributed amount, current value, monthly
contribution). The portfolio total and contribution are reflected in the Monthly evolution.

### Best practices and tips

A library of financial best practices and contextual tips is shown in the active language.

---

## 10. Amortization simulator

### 10.1 Objective

Simulate prepaying final installments (reverse amortization) and see interest saved, months reduced
and the new debt curve.

### 10.2 How to use

Select a registered contract or enter the values manually (outstanding balance, monthly rate, current
installment, extra monthly payment and optional initial lump sum). The simulator recalculates in
real time.

### 10.3 Reverse amortization

The accelerated curve (green) is compared with the baseline curve (red). Alerts explain whether the
installment covers interest and whether prepayment is worthwhile.

### 10.4 Assumptions

The simulation uses compound interest and direct principal amortization; it does not consider
insurance, fees or taxes. Results are educational.

---

## 11. Security settings

Open **Settings** (`/configuracoes`).

At the top of Settings you also find the **Stealth Mode auto-protection** switch (enables masking on tab switch, window blur or after 3 minutes of inactivity; see section 21.1) and the **Recent security activity** card (section 11.7).

### 11.1 Change password

Enter the current password and a new strong password confirmed twice. Changing the password
invalidates old sessions and the new password cannot repeat the last 3 passwords.

### 11.2 Enable 2FA

Enter your current password to start, register the secret key in your authenticator app, confirm with a 6-digit code (the current password is revalidated on enable) and save
the recovery codes. Enabling 2FA returns the remaining recovery code count.

### 11.3 Disable 2FA

Confirm your password to disable two-factor authentication.

### 11.4 Generate new recovery codes

Enter your current password to invalidate unused codes and generate 10 new single-use codes shown
only once.

### 11.5 Language and interface

The language card lets you switch between **Português (pt-BR)** and **English (en-US)** at any time.

### 11.6 Privacy and data

Export a full JSON copy of your data (current password confirmation in the request body, 5 attempts/15 min), sign out all sessions, reset financial data (confirmation
**ZERAR** / **RESET**) or delete your account (confirmation **EXCLUIR** / **DELETE**). The
confirmation word is always shown in the active language.

### 11.7 Recent security activity and alerts

The **Recent security activity** card lists the latest events on your account: successful sign-ins,
failed sign-in attempts, sign-in with expired password, password change/reset, recovery code usage,
2FA enable/disable, recovery code regeneration, sign-out all sessions, financial reset, LGPD export and
account deletion. Each row shows date/time, success or failure and a **Another device/IP** badge when
the event came from an IP hash different from the current one — the raw IP address is never shown. Use
**Refresh** to reload.

When failed sign-in attempts were recorded **before your latest successful sign-in**, the Dashboard
shows a dismissible **Recent sign-in attempts** banner with a **View activity** shortcut. If you do not
recognize an attempt, change your password and generate new recovery codes.

---

## 12. Frequently asked questions

**Does changing the language convert BRL values to USD?**
No. The accounting currency remains BRL (R$); only number/date formatting and texts change.

**Are my files uploaded?**
No. Reading and sanitization happen in your browser; only sanitized rows are sent.

**How do multiple bank accounts work?**
Each account is identified only by a neutral label (`Conta 01`, `Conta 02`, `Conta 03`...; `Account 01`,
`Account 02` in English). When importing a statement, the wizard requires choosing the target account:
if the recognized layout allows matching the same account (profile + last 4 digits), the corresponding
account is pre-selected and you can switch it; otherwise choose **Link to existing account (Conta 01...)**
or **Create new anonymized account (Conta 02...)**. The import updates only the chosen account. On the
dashboard, the **Consolidated Statement by Account (Anonymized)** card and top cards aggregate all active
accounts (respecting the **All accounts (Consolidated)** / specific-account filter); **Total overdraft
used** sums negative balances without offsetting positive balances from other accounts, and **Total
available limit** is calculated individually per account. Accounts can be renamed (neutral label),
reordered or archived via `PATCH /api/accounts/[id]` without deleting their history.

**Does the app show my bank name or code?**
No. By privacy by design (LGPD), no bank name, acronym, COMPE/ISPB code, logo, brand color, `bankCode`,
`profileId`, dedicated `adapterId` or account hash is shown in the UI, HTML/RSC, APIs, errors, audit logs
or exports (including CSV and print/PDF of the consolidated statement). The wizard uses neutral per-layer
labels (*dedicated standard*, *profile*, *generic*, *manual mapping*). Account matching uses `HMAC-SHA256`
with a server secret (`ACCOUNT_HASH_PEPPER`), never plain SHA-256 of a bank code.

**I imported an older statement. Why didn't the balance change?**
That is a retroactive import: when the statement cutoff date is older than the one already saved for the
account, the app stores the transactions and recalculates historical snapshots, but preserves the current
balance, opening balance, cutoff date and checksum already recorded. Import the most recent statement to
update the current position.

**What does the amber “Balances have different statement cutoff dates” warning mean?**
It appears in the Consolidated Statement when active accounts have different `lastStatementDate` values
(more than 3 days apart, different months, or an account without a statement). The sum remains available
but combines positions from different dates — import the pending statements to align cutoff dates.

**How do I export the consolidated statement without exposing sensitive data?**
Use **Export CSV** or **Print / PDF** on the consolidated statement card. The CSV contains only neutral
labels and numbers, protected against CSV formula injection (`CWE-1236`), and print/PDF includes no bank
name. Both record `privacy.report_exported` in the audit trail without storing financial values. In
**Stealth Mode** (`Ctrl/Cmd+Shift+H`), amounts displayed in the card and top cards are masked in the DOM,
`aria-label` and `title`.

**Can I use the same account on multiple devices?**
Yes, up to the session invalidation rules. Signing in again renews the 24-hour session (or the configured SESSION_MAX_AGE_HOURS).

**What happens when my password expires?**
After 15 days the dashboard and APIs are blocked until you renew the password.

**Are default categories translated?**
Yes, default categories are translated for display by their slug; custom categories keep the name
you chose.

**How do I delete my account?**
Delete it yourself in **Settings → Privacy and data (LGPD) → Delete account**: enter your current
password and type the confirmation word shown (`DELETE` in English, `EXCLUIR` in Portuguese). Deletion
is immediate and final: linked data is removed in cascade and all sessions end. Export your data first
if needed.

---

## 13. Troubleshooting

- **Account locked (`ACCOUNT_LOCKED`):** wait the actual time shown — the screen displays the real
  remaining time (seconds, minutes or hours) and a countdown clock, releasing the button when it
  reaches zero. The lock is scoped to email + device/IP (5 failures/15 min) and expires
  automatically; it is never extended by attempts made during the lock. If you have another trusted
  device, sign in from it. For real incidents, administrators can clear a specific email with
  `npm run auth:unlock -- clear --email <email>` (see technical notes).
- **Password expired:** renew it at `/renovar-senha`.
- **2FA code rejected:** check the device clock and try a recovery code if needed.
- **Import found no valid transactions:** check that the document contains date, description and
  amount, review the parser warnings and, for tabular files, use the **assisted manual mapping** card.
- **Submit button disabled or “Choose the account for this statement” warning:** the bank statement has
  no selected account yet (no automatic token/HMAC match). Pick **Link to existing account (Conta 01...)**
  or **Create new anonymized account (Conta 02...)** in the **Account for this statement** selector.
- **`ACCOUNT_NOT_FOUND` / `ACCOUNT_INACTIVE`:** the selected account was deleted, belongs to another user
  or is archived. Reload `/importar` and choose an active account; reactivate the archived account via the
  accounts API/settings before importing.
- **`ACCOUNT_PEPPER_UNAVAILABLE` (`503`) when importing or resolving an account:** `ACCOUNT_HASH_PEPPER`
  is missing or shorter than 32 bytes in production (fail-closed). Administrator: set
  `ACCOUNT_HASH_PEPPER` (≥ 32 bytes) in the environment and redeploy. The app never falls back to weak
  plain SHA-256 of a bank code.
- **Amber “Balances have different statement cutoff dates” warning:** active accounts have different
  `lastStatementDate` values (> 3 days apart, different months or an account without a statement). Import
  the latest statement for each account to align cutoff dates; the consolidated total remains valid but
  combines positions from different dates.
- **Scanned PDF / CAIXA statement without text:** local OCR runs automatically at high resolution;
  wait for the preview and check the balance seal and the **Review needed** flag. If it still fails,
  check image sharpness or import CSV/OFX.
- **OCR takes long or is inaccurate:** reduce the OCR page limit, use a sharp photo without shadows or
  prefer a text-selectable PDF.
- **Quotes unavailable:** the screen shows the latest available values and the fallback indicator.
- **Language did not change:** reload the page; authenticated users have the preference saved in the
  account.
- **`RATE_LIMITED`:** too many requests in a short period; wait for the actual time shown in
  `Retry-After`/`retryAfterSeconds` (seconds, minutes or hours) and the on-screen countdown before
  trying again.
- **Service temporarily unavailable (`503` / `SERVICE_UNAVAILABLE`):** a momentary failure of the
  distributed rate-limit backend. It is neither a wrong password nor an account lock: the screen shows
  a distinct notice (“Authentication service is temporarily unavailable. Please try again in a
  moment.”) and starts no countdown. Try again shortly.
- **`PAYLOAD_TOO_LARGE`:** import above 2 MB/5,000 rows or classifier text above 32 KB; split the file
  into smaller batches or shorten the text.
- **`CAPTCHA_FAILED`:** the anti-bot (Turnstile) token was missing, expired or invalid; reload the
  page, complete the check and try again.
- **`CSRF_BLOCKED` / `CSRF_REJECTED`:** the request came from a different origin or a cross-site
  `Sec-Fetch-Site`; use the official domain and reload the page.
- **`CONFIRM_REVERSE_POCKET_REQUIRED`:** deleting/changing a received work expense requires confirming
  the pocket reversal in the app modal.

**Technical notes (administrators/developers):** the public `GET /api/health` check returns only
`{ "status": "ok" }`; detailed diagnostics live in `GET /api/health/details`
(`Authorization: Bearer <HEALTHCHECK_TOKEN>` or an authenticated session). The `reset-password`
route (`POST /api/auth/reset-password`) uses dual rate limiting (IP + email). Recent activity is served by
`GET /api/account/security-events`. In production, distributed rate limiting requires Upstash Redis
(fail-closed): when Redis is unavailable or misconfigured, authentication routes respond
`503 SERVICE_UNAVAILABLE` with a dedicated message (never a lockout `429`). Login locks expire
automatically (15 min per email + device/IP pair; 5 min global brake) and a hard cap corrects corrupted
`lockedUntil` records.

**Operational login unlock (no public HTTP route):** in a real incident, administrators can inspect
status and clear a specific email's lock with the CLI:

```bash
npm run auth:unlock -- status --email user@example.com
npm run auth:unlock -- clear  --email user@example.com
```

Requires `DATABASE_URL_UNPOOLED` (or `DATABASE_URL`) and `UPSTASH_REDIS_REST_URL`/
`UPSTASH_REDIS_REST_TOKEN` (fallback `KV_REST_API_URL`/`KV_REST_API_TOKEN`); `--env-file <file>`
loads an env file. It deletes the email's `LoginFailureLock` rows, clears the legacy `User` lockout
fields and removes the email rate-limit keys in Upstash without printing tokens, passwords or raw IPs.
Safe SQL equivalent:

```sql
DELETE FROM "LoginFailureLock" WHERE email = lower(trim('user@example.com'));
UPDATE "User" SET "failedLoginAttempts" = 0, "lockedUntil" = NULL WHERE email = lower(trim('user@example.com'));
```

Quality: `npm run lint` via `eslint.config.mjs`; CI lives in `.github/workflows/` (`ci.yml`,
`codeql.yml`) with Dependabot.

---

## 14. Advisor report

### 14.1 The four sections

1. **Executive diagnosis:** real net income, free cash flow, total debt, net worth, personal and
   corporate expenses, reserve and net CDI.
2. **Leak map and alerts:** interest/IOF, non-essential recurring charges, dining/mobility weight and
   pending reimbursements, with estimated impact and recommended action.
3. **Debt action plan:** steps by level and the Avalanche payoff order table with CET, spread, present
   and on-time balances, income commitment and monthly interest.
4. **3-phase investments:** current recommendation, target, contribution, estimated time and products
   with liquidity, risk, expected yield and tax note.

### 14.2 Debt classification by CET

- Level 1 — Toxic / Critical Debt: overdraft and card revolving credit (CET > 5% per month).
- Level 2 — Costly / Unsecured Debt: personal and payroll loans (1.9% < CET ≤ 5% per month).
- Level 3 — Structural / Secured Debt: vehicle financing (1.0% ≤ CET ≤ 1.9% per month).
- Level 4 — Wealth / Long-Term Debt: real estate financing (CET < 1.0% per month).

### 14.3 Investments and reserve

The report recommends the active phase and explains the rationale in the active language.

### 14.4 Print/PDF export

Use **Export / print** to export the report. Semantic colors are preserved with
`print-color-adjust: exact` and signs `+`, `−` and `⇄` keep the meaning in black-and-white.

---

## 15. Monthly evolution

### 15.1 What is compared

**Monthly evolution** (`/evolucao`) compares up to 12 months of income, expenses, free cash flow,
savings rate, debt balance, investments, net worth and reserve months.

### 15.2 Status

Each month receives a status: **Healthy** (green), **Attention** (amber) or **Critical** (red), with
objective reasons calculated from your data and contextual tips.

### 15.3 Charts and table

The screen includes **Income × expenses**, **Debts, investments and net worth** charts and a
month-by-month comparison table with semantic amounts and legend.

---

## 16. Credit card

### 16.1 Invoice cards

Open **Credit card** (`/cartao`) or the dashboard card tab. Cards show total invoice, purchases and
charges (red), limit used (red), available limit (green) and cycle dates.

### 16.2 Invoices and filters

Switch between invoices using the pills or **Current invoice** / **Previous invoice**. The selected
invoice stays in the URL (`?statement=...`).

### 16.3 Categories and purchases

The category donut preserves each category color and translates default category names. The detailed
purchases table shows date, merchant, city, installment, category, reimbursement and amount, with
reconciliation badges in blue for neutral transfers.

---

## 17. Payslip and Brazilian labor deductions

### 17.1 Cards

- **Gross salary (earnings)** in green (`+`).
- **Effective deductions** in red (`−`), excluding bases, FGTS and employer INSS.
- **Biweekly advance** in blue (`⇄`) as a neutral transfer.
- **Net received at closing** in green (`+`).
- **FGTS deposited (8% — informative)** in neutral slate (`INFO`), with bases and 13th salary.

### 17.2 Tables and legal basis

Earnings, effective deductions and biweekly advance tables show codes, descriptions and the legal
explanation for each rubric in the active language, preserving official Brazilian legal references
(such as *Art. 195, II of CF/88 and Law 8.212/1991* and *Art. 462 of CLT*). Payroll loan contracts
detected are listed with hashed contract references and outstanding amounts.

---

## 18. Spending drill-down by category

Clicking a donut slice or **Detail spending** opens the category drill-down dialog with chart total,
category total, personal subtotal and professional subtotal, category filter pills, a rule-memorizing
checkbox and the transaction table. Toggle each row between **Personal** and **Professional** and
optionally memorize the rule for the merchant.

---

## 19. Work expenses and expense reports

Open **Dashboard → Work expenses** (`/dashboard?view=work`).

### 19.1 Cards and charts

- **Total work expenses**, **Receivable (pending)** in amber status, **Reimbursed (pocket)** in green
  and **% of total expenses**.
- Charts by category and by payment method.

### 19.2 Table and actions

- The table lists date, merchant, category, payment method, **Work/Professional** flag (click to
  reclassify as **Personal**; when already **Received**, the app asks for confirmation and reverses the
  pocket atomically — `max(0, balance - amount)` — without double reversal), reimbursement status with
  **Confirm receipt**, and amount. Only `EXPENSE` `PROFESSIONAL` appears in this table; an `INCOME`
  `PROFESSIONAL` entry is not a work expense, but appears as a linking candidate.
- **Link Received Reimbursement** lets you match an employer credit from the statement (Pix/TED that is
  not payroll; `INCOME` `PROFESSIONAL` credits are prioritized and show the *Corporate refund candidate*
  badge) to pending expenses whose total does not exceed the available credit.
- **Export Reimbursement Report (CSV/PDF)** generates an **anonymized** report (no name, email, CPF,
  account or personal identifiers) in the active language, with localized headers, semantic signs
  and print-safe colors. For security, the CSV applies **automatic protection against spreadsheet
  formulas (CSV Formula Injection / CWE-1236)**: if a description/merchant starts with `=`, `+`, `-`,
  `@`, tab or line break, the text is prefixed with an apostrophe (`'`) so Excel/Sheets does not execute
  the formula.

---

## 20. Language and semantic colors

### 20.1 Switching between Portuguese and English

The application supports **Portuguese (`pt-BR`, default)** and **English (`en-US`)** without changing
URLs. The **PT | EN** selector is available:

- in the **main application header** (next to the theme toggle);
- on the **authentication screens** (`/login`, `/cadastro`, `/recuperar-senha`, `/renovar-senha`);
- in **Settings → Interface language** (`/configuracoes`);
- on the public landing page.

When you switch the language:

- The interface, navigation, forms, error messages, tooltips, charts, dates, `aria-label`,
  exported reports, metadata and the `<html lang>` attribute update immediately, preserving active
  filters (`?month=YYYY-MM`, `?view=card|work|payslip`) and your session.
- The preference is stored in the `cf_locale` cookie (`SameSite=Strict`, `Secure` in production,
  1-year validity) and, for authenticated users, persisted in `User.locale` through
  `PATCH /api/account/locale`. On your next sign-in, the saved account language is applied.
- **The accounting currency remains BRL (R$)**. Switching to English only adapts `Intl` formatting
  (separators and dates): `R$ 2.501,66` is displayed as `R$ 2,501.66`. No value is converted to USD.
- The **13 default categories** are translated for display only (by `slug`). Custom categories keep
  exactly the name chosen by the user, and the database keeps storing original names —
  deduplication, merchant rules and keywords are not affected.
- On `/manual`, English content is rendered from `docs/USER_MANUAL.en.md`; Portuguese content is
  rendered from `docs/USER_MANUAL.md`.

### 20.2 Meaning of value colors

All monetary values follow a single semantic convention across dashboards, tables, charts, printing
and reports:

| Color | Tone (`data-amount-tone`) | Meaning | Examples |
| --- | --- | --- | --- |
| **Green** | `in` (sign `+`) | Income, revenue or favorable positive value | `INCOME`, `EARNING`, positive balance, positive free cash flow, received reimbursement, interest saved |
| **Red** | `out` (sign `−`) | Outflow, debit, expense, active debt or negative value | `EXPENSE`, `DEDUCTION`, overdraft used, card invoice, debt balance, interest/IOF |
| **Blue** | `transfer` (sign `⇄`) | Neutral transfer or offset (not counted as income or expense) | `TRANSFER`, reconciled invoice payment, offset biweekly advance, reconciled salary TED/Pix |
| **Gray/slate** | `neutral` (no sign) | Zero amount (`R$ 0.00`) or strictly informative indicator | `PayslipItemKind.INFO`, INSS/IR bases, deposited FGTS, limits and reference amounts |
| **Amber** | status | Alert, transition, pending or provisional state | **Attention** in Monthly evolution, **Pending** in refunds, **Provisional** in payslips |

- Every value also shows an **explicit sign** (`+`, `−` or `⇄`) and a translated `aria-label`
  (for example, `Income of R$ 2,501.66` / `Entrada de R$ 2.501,66`), ensuring accessibility for
  color-blind users and readable contrast in black-and-white printing.
- Main financial tables include the micro-legend **Income / Positive · Expense / Debit / Negative ·
  Neutral transfer · Zero / Informative · Attention / Pending / Provisional**.
- **Preserved exception:** category badges and slices of the *Spending by category* donut chart keep
  each category's custom color (`Category.color`). Only monetary values, signs, arrows and type
  badges follow green/red/blue.
- PDF reports and the Advisor report use `print-color-adjust: exact` to preserve colors when
  printing, and the `+`, `−` and `⇄` signs keep meaning in black and white.
- Minimum contrast is **WCAG AA (≥ 4.5:1)** in light and dark themes; tones such as `emerald-500` are
  not used as text on white (the token uses `emerald-700`/`rose-700`/`blue-700` in light mode and
  `emerald-400`/`rose-400`/`blue-400` in dark mode).

---

## 21. Visual Lab and chart privacy

Open **Intelligence → Visual Lab** (`/laboratorio`). It contains **10 interactive visualizations**
built with Recharts 2.15 and pure SVG, rendered 100% in your browser, with no telemetry and no
chart/analytics CDNs. Data reaches the browser only as aggregated, sanitized DTOs (numbers, enums,
dates, colors and labels without PII): never CPF/CNPJ, account, branch, third-party names,
`contractRef` or raw descriptions.

> **Educational notice (CVM):** all Visual Lab and wealth gauge content is educational and
> informational, based exclusively on your sanitized data. It is not investment advice, an offer or
> consultancy under CVM rules.

### 21.1 Global Privacy Bar

At the top of every financial panel the **Privacy Bar** offers:

- **Stealth Mode** (eye icon) — also toggled by **`Ctrl+Shift+H`** (**`⌘⇧H`** on Mac).
- **Index Mode (Base 100)** — safe sharing mode.
- **Export my data** shortcut (opens Settings → Privacy and data/LGPD).

#### Stealth Mode (anti-shoulder surfing)

- Replaces monetary values with **`R$ ••••.••`** (and numbers with **`•••`**) in cards, charts,
  axes, tooltips, tables and screen-reader summaries — the real value is not present in the DOM,
  `aria-label` or `title`.
- Chart proportions, slices, bars, semantic colors and trends remain visible.
- In **Settings** (`/configuracoes`), the **Stealth Mode auto-protection** switch automatically
  enables masking when switching tabs (`visibilitychange`), losing window focus (`blur`) or after
  **3 minutes of inactivity**. The preference is stored locally as a boolean only (no financial
  data).
- In the calendar heatmap, Stealth Mode replaces values with **intensity levels 1–5** (Low → High).

#### Index Mode (Base 100)

- Ideal to show a chart to a mentor, spouse or consultant **without revealing salaries, expenses or
  debts in currency**.
- Time series are renormalized to **index 100** at the first valid value; compositions become
  **percentages**; account/merchant labels are replaced by generic ones (`Categoria #1`,
  `Dívida N1 #1`).
- Normalization happens **on the server**: the `/api/insights/charts?mode=index` response contains no
  absolute currency values.
- SVG/PNG/Print exports receive the watermark **“Visualização Protegida • Base 100 • Sem PII”** and
  the `privacy.report_exported` event is recorded in the audit log (without financial values,
  descriptions or PII).

### 21.2 Privacy X-Ray and accessible table

Every chart card includes:

- **Shield icon (Privacy X-Ray):** opens a popover with **Origin** (aggregated sanitized data from
  the authenticated user; for Selic/CDI indicators, a `live (BCB)` or `local fallback` badge),
  **Purpose** (educational planning/personal diagnosis), **Excluded data** (CPF/CNPJ, account,
  branch, contract, third parties, email, raw files), **Processing** (`100% local in browser
  memory` for simulations or `server isolated by userId` for history) and **Data subject rights
  (Art. 18)** with shortcuts to Privacy Settings and JSON export.
- **View data table:** accessible tabular equivalent for every chart (headers and caption),
  keyboard/screen-reader navigable; the chart summary is exposed in a dynamic `aria-label` (masked
  in Stealth Mode).
- **Exports:** **CSV** (cells protected against spreadsheet formulas, `CWE-1236`), **SVG** and
  **PNG** (sanitized markup, no `<script>`, `<foreignObject>` or `on*` attributes) and
  **Print/PDF** (with the seal “Relatório sanitizado — sem identificadores pessoais”).

### 21.3 The 10 visualizations

1. **Leak Vortex & “What if I cut it today?”** — bubbles in three severity rings: critical
   (overdraft interest, revolving, IOF), costly (insurance, subscriptions, non-essential recurring
   charges) and variable (dining out, mobility/apps, one-off shopping). Click a bubble or use
   **Keep / 50% / Cut** to simulate, in memory only, monthly savings, annual savings compounded at
   net CDI and days less in the red.
2. **Installment Relief Tunnel** — projects 1 to 24 months of card and debt installments as stacked
   bars + total line. **Relief cliffs** (amber markers) highlight months when installments end and
   free up cash flow. Click a month/bar to open the side drawer with category, `XX/YY` installment,
   type and amount (or index/percentage in Index Mode), with no personal data.
3. **Corporate Float Bridge — Pocket vs. Company** — shows the anatomy between personal expenses,
   pending/received work expenses and the protected pocket. The card highlights the **Mask Effect**
   (how much of the negative balance/invoice belongs to the company). **Simulate reimbursements paid
   today** animates, locally, the move to the pocket and zeroes the mask effect.
4. **Debt Battle Map: CET × Net CDI** — bubble matrix with CET `% p.m.` on X, balance (or relative
   index) on Y and income commitment as bubble size; reference lines for net CDI (`CDI × 0.85`) and
   N1–N4 bands. The **Smart Swap vs. Bad Swap** comparator shows the spread and estimated
   savings/loss when swapping two selected debts.
5. **Liquidity Pulse — Calendar Heatmap** — each day of the month shows income (green), expenses
   (red), neutral transfers (blue) and scheduled future outflows (dashed amber outline). Click a day
   for details; in Stealth Mode it shows only levels 1–5.
6. **Morph Lens: Personal × Work × Total** — **Total | Personal Life Only | Work Only** selector
   synced to the URL (`?scopeView=all|personal|professional`). Switching recalculates indicators and
   the monthly chart, comparing the **apparent budget** with the **real personal living cost**;
   months without `MonthlySnapshot` are flagged as gaps, without inventing data.
7. **Payslip Anatomy Waterfall** — Earnings → Effective Deductions → Biweekly Advance (neutral
   transfer) → Net at closing, with an informative FGTS side bar (outside the sum) and a semicircular
   **payroll margin gauge (35% limit)**. Click any block to see the labor legal basis
   (`labor-law.ts`) in the active language, without registration, CPF, employer or contract.
8. **3-Phase Wealth Compass** — radial gauge with stages: Phase 1 (stop N1 toxic debt and build a
   1-month initial reserve), Phase 2 (ideal 3–6 month reserve and attack N2) and Phase 3
   (diversification/wealth). Shows percentage progress, educational **next mathematical step** and
   optional comparison with public BCB Selic/CDI, with a `live` or `fallback` badge.
9. **“What-If” Scenario Simulator** — **100% local in-memory** laboratory (green banner “nothing is
   sent to the server”): adjust extra monthly debt payment, percentage cut in non-essential
   recurring expenses and variable expenses, and freeze new card installments. Compares the
   **Current Trajectory** (dashed red) with the **Optimized Trajectory** (green) using the Avalanche
   method, showing months saved, interest avoided, freed cash and estimated freedom date.
   **Reset simulation** clears state immediately; no slider triggers any request.
10. **Integrity & Accounting Reconciliation Panel** — shows how many invoice payments were
    reconciled as `TRANSFER`, how many payroll credits were reconciled with the payslip, how many
    entries are **To review**, months with complete `MonthlySnapshot` vs gaps, 2FA enabled, last
    sanitized document and locally removed PII counter. It is a data-confidence indicator with no
    PII.

### 21.4 Session isolation

When signing out, signing out all sessions, deleting the account or resetting financial data, the app
clears the in-memory browser data cache (SWR), the BI Studio local state and session cookies,
preventing previous financial information from remaining visible on shared devices.

### 21.5 BI & 3D Studio (new in v1.13)

At the top of **Visual Lab** (`/laboratorio`, shortcut `/laboratorio#bi-studio`) is the **BI & 3D
Studio**; the Dashboard gained only a discreet **BI Executive Panel** shortcut to open it, without
changing the default *Checking account* tab. The 10 classic visualizations remain available right
below. Everything runs in your browser/server with sanitized data and integer cents (no data is sent
to Power BI, CDNs, remote fonts or LLMs).

- **Slicers and cross-filtering:** the side panel (or **Filters** drawer on mobile) offers
  **Anonymized accounts** (`Conta 01`, `Conta 02`…), **Categories** (keeping the original color),
  **Period**, **Scope** (Personal/Work), **Type**, **Only manually adjusted** (includes manually
  corrected amounts/types) and sanitized search. Active filters appear as chips at the top with
  **Clear all** and sync to the URL (`bi_*`, never touching `?detalhe=`, `?month=`, `?view=` or
  `?account=`). Clicking a **Small Multiples** title or a 3D bar/prism applies **cross-filter** to
  every widget; **Ctrl/Cmd/Shift+click** accumulates values and clicking the same value again clears
  it. `TRANSFER` and `REFUND` are neutral and never inflate income/expenses.
- **Executive KPIs:** **Income**, **Expenses** and **Result/Free cash flow** cards with highlighted
  value, 12-month sparkline, **MoM** (and **YoY** when history exists), bullet bar against the
  6-month average or the 20% savings target, and a manual-adjustment badge.
- **Waterfall — Cash Bridge:** `Opening balance → +Income → −Fixed expenses → −Variable expenses →
  −Charges/Interest → ±Neutral transfers → Closing balance`, with a **“Closing verified in cents”**
  badge and an option to show/hide neutral transfers. Rich tooltips show share, change and
  mini-trend.
- **Dynamic Matrix (Pivot):** switch between **Scope → Category → Account** and **Year → Quarter →
  Month**, expand/collapse each level, multi-sort columns with **Shift/Ctrl+click** on the header
  (first column pinned), view data bars and subtle color scaling, subtotals and grand total. Click
  any Income/Expenses/Result/Transactions cell to open **Drill-through** with the transactions that
  compose the value (sanitized description, category, anonymized account, amount and “Manually
  adjusted amount” badge when applicable; `Esc` closes).
- **Decomposition Tree:** choose **Explain expenses** or **Explain income** and click branches to
  choose the next dimension (Scope, Category, Account, Fixed vs. Variable, Reimbursable).
- **Small Multiples:** synced grid on the same Y scale comparing the monthly path of top
  **Categories** or **Accounts**; each mini-chart title acts as a cross-filter.
- **What-If Parameters:** sliders for **variable expense cut (%)**, **extra monthly debt payment**
  and **hypothetical income change (%)** recalculate projected free cash flow, payoff term, interest
  and amortization curve (Avalanche) in real time without changing the database. Local educational
  simulation — not investment advice (CVM).
- **Local structured Q&A:** **“Ask your data”** bar with token autocomplete (`tipo:saida`,
  `categoria:alimentacao`, `conta:"Conta 01"`, `valor:>500`, `periodo:ultimos-3-meses`,
  `escopo:pessoal`, `manual:sim`, `texto:...`). No question leaves the device/server and there is no
  external AI; invalid tokens show a text error and malicious content is sanitized.
- **Editable layout and gallery (desktop ≥ 768 px):** the layout is **locked by default**; click
  **Edit layout** to drag by the handle, resize with the mouse or accessible keyboard sliders
  (arrow keys), save (debounced auto-save or **Save layout** button) or **Restore default**. The
  **Widget gallery** hides/shows widgets without losing saved positions. On mobile (< 768 px)
  widgets stack in one column and drag/resize is disabled.
- **Focus Mode:** the expand button in the header (or widget menu) opens the widget full screen;
  `Esc` closes it and returns focus to the trigger button.
- **Bookmarks:** type a name and click **Save bookmark** to store the current layout, validated
  filters (accounts, categories, scope, type, months, manual-only) and camera preset. Click a
  bookmark to reapply it (survives reload); the trash icon deletes it. Free search, amount ranges,
  values and PII are never saved.
- **Analytical 3D charts:** **3D Expense Landscape** (Category × Month × Amount/Index, chamfered bars
  in the category color; click applies cross-filter), **3D Amortization & Interest Surface** (monthly
  CET × Term × interest cost per 100 units, with current debt points and What-If scenario points) and
  **3D Cashflow Comparison Cube** (anonymized account × Income/Expenses/Transfers × amount/index, in
  the semantic green/red/blue colors). Drag to orbit, wheel to zoom, choose **Isometric/Top/Front/
  Reset** presets and switch with one click **3D | 2D | Table** (the accessible table shows the same
  data in cents/points). If the device lacks WebGL or the context is lost, the app warns and
  automatically renders the equivalent 2D version. In **Stealth Mode** the 3D scene is replaced by a
  neutral masked panel, with no values in Canvas, DOM or `aria-label`; in **Index Mode (Base 100)**
  every chart, table and 3D view uses `pts` (no cash amount travels over the network). Zero external
  textures/HDRIs/CDNs.
- **Audited exports:** in each widget’s `…` menu, **Export CSV** (sanitized against CWE-1236 formula
  injection), **Export PNG** (generated locally on Canvas, watermarked in Base 100/Stealth) and
  **Print** (clean `@media print`). All log `privacy.report_exported` without PII/values. In Stealth
  or Index mode no cash amount is exported.
- **Privacy:** workspaces/bookmarks store only layout (`x, y, w, h`), visible widgets, validated
  filter keys and camera preset; audit logs record only action/opaque IDs/counters. Logout and
  financial reset also clear the BI local state.

---

## 22. Install on mobile (Android & iPhone)

Consultor Financeiro is an **installable PWA**: you can add the app to your Home Screen and open it
in **full screen (standalone mode)** with the **Finanças** icon, keeping exactly the same backend,
authentication and security rules (24-hour session, 2FA, CSRF, LGPD).

### 22.1 Android (Chrome / Edge)

1. Open `https://myplanejafinance.vercel.app` and sign in.
2. Open **Settings → Install app**. If the browser offers installation, tap **Install app** and
   confirm.
3. Alternatively, use the browser menu **(⋮) → Install app** or **Add to Home screen**.
4. The **Finanças** icon appears on the Home Screen and opens the app in full screen, starting at
   `/dashboard` (if you are not signed in, the normal flow redirects to `/login`).

### 22.2 iPhone / iPad (Safari)

1. Open the site in **Safari** and sign in.
2. Tap **Share** (square with arrow icon).
3. Choose **Add to Home Screen**.
4. Tap **Add**. The app opens in full screen with the **Finanças** icon.

The **Install app** card in **Settings** shows these visual steps on iOS and the **App installed on
this device** status when the app is already running in standalone mode — with no intrusive popups.

### 22.3 LGPD privacy and offline usage

- **Zero financial-data cache:** the PWA Service Worker stores only the `/offline` page and static
  icons. It **never** caches `/api/*` responses, RSC payloads (`?_rsc=`), authenticated pages
  (Dashboard, Transactions, Card, Refunds, Evolution, Advisor, Simulator, Import, Settings, Manual),
  responses with `Set-Cookie` or `Cache-Control: private`/`no-store`, or any request with
  `Authorization` or a method other than `GET`.
- **Offline page:** if you lose connectivity while navigating, the app shows a lightweight public
  page with **“You are offline”** and a **Try again** button — with no balances, transactions or
  financial data. When you reconnect, sign in to your account as usual.
- **Clean logout:** when signing out, signing out all sessions or deleting the account, the app sends
  `CLEAR_ALL_CACHES` to the Service Worker and clears the device's `CacheStorage`, in addition to
  session cookies and the in-memory cache.
- **Security preserved:** the PWA uses the same strict CSP with `nonce`/`strict-dynamic`,
  `manifest-src 'self'`, `worker-src 'self' blob:` and `img-src 'self' data: blob:`. The Service
  Worker is registered only in production (or with an explicit test flag), without interfering with
  development.

---

## 23. Transaction duplicates

The app detects potentially duplicated transactions by comparing **civil date**, **exact amount in
cents**, **type** and **anonymized account** (`Conta 01`, `Conta 02`... or `No account`). The account
is always a neutral label: no bank name, COMPE, ISPB, logo or banking data is used or displayed.

### 23.1 What counts as a duplicate

- **High confidence:** same date, same amount, same type, **same account** and equivalent description.
- **Medium / No account:** same date and amount with at least one transaction **without an account**
  (legacy) or, in the same account, a divergent description (truncated text, OCR error etc.). It
  **always requires your confirmation** — it is never deleted automatically.
- **Sanitized collision:** generic anonymization placeholders (such as `PIX ENVIADO [PESSOA REMOVIDA]`
  or `[CNPJ REMOVIDO]`) on the same date, amount and account. The app shows the warning: *“Identical
  sanitized descriptions may represent different people or recipients — confirm before deleting.”*
- **Different filled accounts** (`Conta 01` ≠ `Conta 02`) **do not** block manual entries. In the
  scan and when importing into a new account, identical data across different accounts appears as a
  medium-confidence suspicion (for example, the same statement imported into two accounts), for human
  review only.
- **Installments and cards:** different installments (`01/10` × `02/10`), different statements or
  reference months are never treated as duplicates; lines from different payslips are not compared.
- **Inside the same file:** repeated rows in a batch are flagged as intra-file duplicates.

### 23.2 Warning when creating or editing manually

Before saving, the app compares the transaction with existing ones on the same day:

1. The amber **“Possible duplicate expense”** dialog (or **“Possible duplicate transaction”**) shows
   **Already registered** × **New transaction** side by side, with date, sanitized description,
   account, category, payment method, scope and amount.
2. The default action and initial focus are on **Do not launch** — the form stays open so you can fix
   whatever is needed.
3. To save anyway, click **Launch anyway**. Optionally check **“Do not warn again for this pair”** to
   dismiss future warnings between those two transactions.
4. When editing a transaction, the warning only appears if date, amount, account or type changes.

### 23.3 “Review duplicates” window

There are three ways to open it:

- Through the **“X possible duplicate(s) found”** banner on the **Dashboard** and **Transactions**,
  button **Review duplicates**.
- Through the **Scan duplicates** button in **Transactions** and **Settings** (section **Duplicate
  transactions**).
- Inside the **Spending breakdown by category** modal, through the **Review duplicates** button.

The window opens as a side Drawer (full screen on mobile) with:

- **Impact summary:** amount possibly duplicated in cents (e.g., “R$ 1,183.26 possibly duplicated
  across 1 group(s)”) and counts by confidence.
- **Filters:** **All | High confidence | Medium / No account | Sanitized collision | Ignored** and
  **Scan again**.
- **Group cards:** each candidate shows date, sanitized description, **Account** (`Conta 01`,
  `Conta 02` or `No account`), category, payment method, scope, origin (Imported/Manual + creation
  date), reconciliation/reimbursement/manual-adjustment badges, amount and the **Recommended to keep**
  badge. The app recommends keeping, in order: reconciled transaction; received/pending reimbursement;
  manually edited; with a linked account; oldest/imported.
- **Selection and actions:** select the radio of the transaction to **keep** (default: recommended)
  and click **Delete duplicate(s)**; or click **Keep both (not a duplicate)** to move the group to
  **Ignored**, where **Move back to review** returns it.
- **Batch action:** **Delete recommended duplicates (high confidence)** only acts on high-confidence
  groups in the same account. Medium groups, sanitized collisions, different accounts, received
  reimbursements and reconciled transactions are always skipped by the batch action.
- **Extra confirmations:** if deletion removes a work expense already received, the app asks you to
  confirm reversing the amount from the reimbursement pocket (clamped at zero); if it removes a
  reconciled transaction (card statement, payslip or account transfer), it asks for confirmation and
  automatically restores the opposite leg. The last transaction in a group is never deleted.
- **Positive empty state:** “No duplicates found in the analyzed transactions.”

### 23.4 Spending breakdown by category

The **Spending breakdown by category** modal (Dashboard) now includes the anonymized **Account**
column (`Conta 01`, `Conta 02`... or `No account`). Rows belonging to a suspect group in the period
get an **amber highlight** and the **Possible duplicate** badge, and a banner at the top of the modal
shows how many suspect transactions exist with the **Review duplicates** shortcut. When you delete a
duplicate in the review window, totals, subtotals, category pills, rows and counts in the modal update
**immediately**, with no page refresh.

### 23.5 Privacy and security

- No sensitive description, bank name, COMPE, ISPB, fingerprint or raw link is sent to the audit
  trail; events record only codes and aggregated counters.
- With **Stealth Mode** (`Ctrl/Cmd+Shift+H`) enabled, values, impacts and deltas in the window are
  masked in the DOM, `title` and `aria-label`.
- **Deleting a duplicate is permanent** in the app. When in doubt, use **Keep both (not a duplicate)**;
  you can reverse that decision later under **Ignored → Move back to review**.
- Operators with server access can check and remove duplicates from the command line with
  `npm run tx:dedupe` (`--dry-run` by default, read-only), as described in the Technical Documentation.

---

## Support

- See also `docs/TECHNICAL_DOCS.md` for architecture details.
- Open an issue in the project repository.
- In case of a security incident, open a private report at
  [github.com/jssjesus89/myplanejafinance/security/advisories/new](https://github.com/jssjesus89/myplanejafinance/security/advisories/new)
  or follow the channel described in `SECURITY.md`.
