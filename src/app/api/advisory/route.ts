import { logFailure } from "@/lib/logger";
import { apiError, json, requireApiUser } from "@/lib/api";
import { buildAdvisoryReport, type AdvisoryImportSummary } from "@/lib/advisory";
import { getIndicators } from "@/lib/market";
import { getDashboardData, getLatestImportSummary } from "@/lib/repository";
import { importMetadataSchema } from "@/lib/validators";
import { getServerLocale } from "@/lib/i18n/server";
import type { DocumentMetadata } from "@/lib/import/types";

export const dynamic = "force-dynamic";

const num = (value: number | null | undefined) => (value === null || value === undefined ? null : value);
const numOrZero = (value: number | null | undefined) => (value === null || value === undefined ? 0 : value);

function toImportSummary(
  latest: Awaited<ReturnType<typeof getLatestImportSummary>>,
): AdvisoryImportSummary | null {
  if (!latest) return null;
  const parsed = importMetadataSchema.safeParse(latest.metadata);
  if (!parsed.success) return null;

  const bank = parsed.data.bank;
  const payslip = parsed.data.payslip;
  const creditCard = parsed.data.creditCard;
  const financing = parsed.data.financing;
  const other = parsed.data.other;

  const metadata: DocumentMetadata = {
    documentType: latest.documentType,
    bank: bank
      ? {
          closingBalance: num(bank.closingBalance),
          overdraftLimit: num(bank.overdraftLimit),
          overdraftUsed: num(bank.overdraftUsed),
          overdraftAvailable: num(bank.overdraftAvailable),
          totalIncome: numOrZero(bank.totalIncome),
          totalExpenses: numOrZero(bank.totalExpenses),
          recurringIncome: numOrZero(bank.recurringIncome),
          extraIncome: numOrZero(bank.extraIncome),
          pixTransfers: numOrZero(bank.pixTransfers),
          autoDebits: numOrZero(bank.autoDebits),
          insurance: numOrZero(bank.insurance),
          subscriptions: numOrZero(bank.subscriptions),
          overdraftInterest: numOrZero(bank.overdraftInterest),
          iof: numOrZero(bank.iof),
        }
      : undefined,
    payslip: payslip
      ? {
          baseSalary: num(payslip.baseSalary),
          advance: num(payslip.advance),
          inss: num(payslip.inss),
          irrf: num(payslip.irrf),
          payrollLoans: num(payslip.payrollLoans),
          netRealIncome: num(payslip.netRealIncome),
        }
      : undefined,
    creditCard: creditCard
      ? {
          invoiceTotal: numOrZero(creditCard.invoiceTotal),
          installmentTotal: numOrZero(creditCard.installmentTotal),
          futureCommitted: numOrZero(creditCard.futureCommitted),
          reversed: numOrZero(creditCard.reversed),
          reimbursableTotal: numOrZero(creditCard.reimbursableTotal),
          installmentCount: numOrZero(creditCard.installmentCount),
        }
      : undefined,
    financing: financing
      ? {
          system: financing.system ?? null,
          installment: num(financing.installment),
          monthlyRate: num(financing.monthlyRate),
          annualRate: num(financing.annualRate),
          cetMonthly: num(financing.cetMonthly),
          cetAnnual: num(financing.cetAnnual),
          totalInstallments: num(financing.totalInstallments),
          paidInstallments: num(financing.paidInstallments),
          payoffBalance: num(financing.payoffBalance),
          onTimeBalance: num(financing.onTimeBalance),
          savings: num(financing.savings),
        }
      : undefined,
    other: other
      ? {
          total: numOrZero(other.total),
          boletos: numOrZero(other.boletos),
          receipts: numOrZero(other.receipts),
          byCategory: other.byCategory ?? {},
        }
      : undefined,
    totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 },
  };

  return { documentType: latest.documentType, metadata };
}

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  try {
    const locale = await getServerLocale();
    const [dashboard, indicators, latestImport] = await Promise.all([
      getDashboardData(auth.user.id),
      getIndicators(),
      getLatestImportSummary(auth.user.id),
    ]);

    const report = buildAdvisoryReport({
      metrics: dashboard.metrics,
      debts: dashboard.debts,
      accounts: dashboard.accounts,
      recurring: dashboard.recurring,
      transactions: dashboard.transactions,
      categories: dashboard.categories,
      indicators,
      refundPocket: dashboard.refundPocket,
      importSummary: toImportSummary(latestImport),
      locale,
    });

    return json({ ok: true, report });
  } catch (error) {
    logFailure("error", "advisory.load_failed", error);
    return apiError("Não foi possível gerar o parecer agora.", 500, "INTERNAL_ERROR");
  }
}
