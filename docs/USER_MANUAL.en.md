# User Manual — Consultor Financeiro

> Version 1.0 — Updated December 2026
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
3. The session lasts **exactly 15 days** and is renewed only on a new sign-in.

After **5 invalid attempts**, the account is locked for **15 minutes**. The lock expires
automatically: the message shows the actual remaining minutes and, at the end of the window, the
counter resets without support intervention.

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
marks the mode.

---

## 3. Security and privacy

### 3.1 Account protections

- Strong password with bcrypt hash (cost 12) and history of the last 3 passwords.
- Optional TOTP 2FA with 10 single-use recovery codes.
- Session in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie with 15-day expiration and
  invalidation by session version.
- Temporary lock after 5 invalid login attempts.
- AES-256-GCM encryption for sensitive fields (such as notes).
- CSRF protection through Origin validation (`guardRequest`) and CSP with dynamic nonce in
  `src/middleware.ts`.
- Strict per-user scoping (`userId`) on every query and API route (anti-IDOR).

### 3.2 LGPD

You can export all your data and delete your account at any time in **Settings → Privacy and data
(LGPD)**. Logs are pseudonymized, no banking credentials are requested and imported files never
leave your device.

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

### 4.1 Period filters

- **Current month**, **Last month** and **Previous months** navigate the statement, card invoice and
  payslip of the selected competence.
- The **Days window** limits the bank statement by date range.
- The monthly history dialog shows which months have a statement, card invoice or payslip and the
  financial health indicator (Healthy / Attention / Critical).
- Viewing a retroactive period shows a banner with a shortcut **Back to Current month**; the URL
  keeps the selected period (`?month=YYYY-MM`).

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

### 5.2 Editing and deleting

Use the pencil or trash icons on each row. Deleting asks for confirmation and cannot be undone.
The reimbursement badge can be confirmed as received directly from the table. If an edit changes a
received **Work** expense to **Personal** (or changes its type), the app opens the **“Reverse from
Refund Pocket?”** confirmation before saving: confirming reverses the amount atomically from the
protected pocket (`max(0, balance - amount)`, never negative), clears `isReimbursable`/reimbursement
status and records an audit log entry.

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

---

## 6. Statement and document import

Open **Import statement** (`/importar`). Reading and sanitization happen **100% in your browser**;
the original file is never sent or stored.

### 6.1 Document types

- **Bank statement** — balances, overdraft, Pix, auto debits, insurance, subscriptions, interest, IOF.
- **Payroll / payslip** — earnings and deductions with legal basis, INSS/IRRF, advance, payroll
  loans, informative FGTS, period vs. payment date, real net income.
- **Credit card invoice** — one-time purchases, installments XX/YY, committed future balance and
  refunds.
- **Vehicle financing** and **Real estate financing** — PRICE/SAC, installment, CET, paid
  installments, cash vs. on-time balance and payoff savings.
- **Other expenses and bills** — utility bills, bank slips and receipts automatically categorized.

### 6.2 Supported formats

CSV, TSV, OFX, PDF (text or scanned with local OCR), XLSX, XLS, XLSM, XLSB, ODS, PNG, JPG and WebP,
up to 8 MB. Text PDFs support up to 60 pages; local OCR has a configurable page limit (default 12).

### 6.3 Local reading and OCR

The parser reconstructs text layout locally using pdf.js, SheetJS and tesseract.js. The file name is
never sent. Progress is shown in the browser.

### 6.4 Sanitization

Before any request, the redaction engine removes CPF, CNPJ, branch, account, card, IBAN, Pix keys,
phone, email, address, PIS, registration and contract identifiers, as well as third-party names
detected as the holder. The sanitized preview shows how many sensitive items were masked and which
redactions were applied.

### 6.5 Five-step flow

1. Select the document type and file.
2. Review the automatic suggestion and sanitized preview.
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
   removed.
5. Confirm and send only the sanitized payload (with `scope` per row; no file name, PII or free text).
   When there are non-payroll `INCOME` `PROFESSIONAL` credits and pending expenses, the final summary
   shows the **Link Received Reimbursements** button → `/dashboard?view=work`.
6. Optionally save financing contracts identified in the document.

### 6.6 What is removed

The payload never contains file names, account numbers, CPF/CNPJ, card, address, PIS, registration,
contract numbers or raw document text. Only date, clean description, amount, type, installment,
category, flags and aggregated numeric metadata are sent.

### 6.7 Aggregated metadata

Bank, payslip, credit card, financing and other-expense metadata are extracted locally and sent
only as numeric aggregates (balances, limits, totals, rates, CET, installments, FGTS, bases). The batch
also stores `scopeSummary` with numeric counters/values only (`personalCount`, `professionalCount`,
`personalExpenseTotal`, `professionalExpenseTotal`, `professionalIncomeTotal`), recomputed on the
server; strict Zod schemas reject extra fields and PII/free text in `ImportBatch.metadata`.

### 6.8 Contracts and debts

For financing documents, an optional card lets you create a new debt or update an existing contract
when the document reports the present payoff balance. This feeds the Dashboard, the N1–N4 debt
classifier and the Advisor report.

### 6.9 Anti-duplication reconciliation

The importer detects card invoice payments and loan installments already registered, converting
duplicates into neutral `TRANSFER` entries so expenses are not counted twice. Salary TEDs reconciled
with the payslip advance are also neutral transfers.

### 6.10 Deduplication

A SHA-256 fingerprint (`cleanFingerprint`) over the sanitized payload prevents importing the same
transaction twice. It is independent of the interface language.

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

### 6.12 Multi-institution recognition

Layouts from the main Brazilian banks and card issuers are recognized automatically; unsupported
layouts can still be imported from CSV/OFX.

### 6.13 Automatic dashboard synchronization

After import, the account balance, debts, recurring expenses, refund pocket, card statements,
payslips and merchant rules are synchronized automatically.

### 6.14 Detailed payslip (definitive vs. provisional)

A provisional payslip is replaced automatically when the definitive statement for the same period
and type is imported, without duplicating entries. The detailed preview shows earnings, effective
deductions, biweekly advance as a neutral transfer, net received, FGTS and bases, payroll loan
contracts and legal explanations in the active language.

### 6.15 Automatic payment method

The payment method is inferred from the document type and description (Pix, credit card, debit card,
auto debit, bank slip/boleto, TED/DOC, payroll, cash or other) and can be adjusted manually.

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

### 11.1 Change password

Enter the current password and a new strong password confirmed twice. Changing the password
invalidates old sessions and the new password cannot repeat the last 3 passwords.

### 11.2 Enable 2FA

Generate the secret key, register it in your authenticator app, confirm with a 6-digit code and save
the recovery codes. Enabling 2FA returns the remaining recovery code count.

### 11.3 Disable 2FA

Confirm your password to disable two-factor authentication.

### 11.4 Generate new recovery codes

Enter your current password to invalidate unused codes and generate 10 new single-use codes shown
only once.

### 11.5 Language and interface

The language card lets you switch between **Português (pt-BR)** and **English (en-US)** at any time.

### 11.6 Privacy and data

Export a full JSON copy of your data, sign out all sessions, reset financial data (confirmation
**ZERAR** / **RESET**) or delete your account (confirmation **EXCLUIR** / **DELETE**). The
confirmation word is always shown in the active language.

---

## 12. Frequently asked questions

**Does changing the language convert BRL values to USD?**
No. The accounting currency remains BRL (R$); only number/date formatting and texts change.

**Are my files uploaded?**
No. Reading and sanitization happen in your browser; only sanitized rows are sent.

**Can I use the same account on multiple devices?**
Yes, up to the session invalidation rules. Signing in again renews the 15-day session.

**What happens when my password expires?**
After 15 days the dashboard and APIs are blocked until you renew the password.

**Are default categories translated?**
Yes, default categories are translated for display by their slug; custom categories keep the name
you chose.

---

## 13. Troubleshooting

- **Account locked:** wait 15 minutes; the lock expires automatically.
- **Password expired:** renew it at `/renovar-senha`.
- **2FA code rejected:** check the device clock and try a recovery code if needed.
- **Import found no valid transactions:** check that the document contains date, description and
  amount, and review the parser warnings.
- **OCR takes long:** reduce the OCR page limit or import only the relevant pages.
- **Quotes unavailable:** the screen shows the latest available values and the fallback indicator.
- **Language did not change:** reload the page; authenticated users have the preference saved in the
  account.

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
  and print-safe colors.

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

## Support

- See also `docs/TECHNICAL_DOCS.md` for architecture details.
- Open an issue in the project repository.
- In case of a security incident, open a private report at
  [github.com/jssjesus89/myplanejafinance/security/advisories/new](https://github.com/jssjesus89/myplanejafinance/security/advisories/new)
  or follow the channel described in `SECURITY.md`.
