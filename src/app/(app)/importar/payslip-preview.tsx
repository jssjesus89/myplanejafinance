"use client";

import {
  ArrowLeftRight,
  BadgeCheck,
  CalendarClock,
  FileWarning,
  Landmark,
  Scale,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getLaborLawForRubric } from "@/lib/finance/labor-law";
import { payslipClosureCheck, summarizePayslipItems } from "@/lib/finance/payslip";
import type { PayslipMetadata, PayslipRubricItem } from "@/lib/import/types";
import { formatBRL } from "@/lib/utils";

function isoDate(value: string | null | undefined) {
  if (!value) return "não identificado";
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

export function PayslipPreview({ payslip }: { payslip: PayslipMetadata }) {
  const items = payslip.items ?? [];
  if (items.length === 0) return null;

  const earnings = items.filter((item) => item.kind === "EARNING");
  const deductionItems = items.filter((item) => item.kind === "DEDUCTION");
  const transferItems = items.filter((item) => item.kind === "TRANSFER");
  const summary = summarizePayslipItems(items);
  const gross = payslip.grossTotal ?? summary.earnings;
  const effectiveDeductions = summary.effectiveDeductions;
  const advanceTotal = summary.advanceTotal;
  const net = payslip.netTotal ?? gross - effectiveDeductions - advanceTotal;
  const closure = payslipClosureCheck({
    grossTotal: gross,
    effectiveDeductions,
    advanceTotal,
    netTotal: net,
  });
  const loans = payslip.loans ?? [];
  const isProvisional = Boolean(payslip.isProvisional);
  const isVacation = payslip.kind === "VACATION";

  const indicators: Array<{ label: string; value: string; hint?: string }> = [
    {
      label: "FGTS do mês (1330)",
      value: payslip.fgtsMonth != null ? formatBRL(payslip.fgtsMonth) : "—",
      hint: "Informativo (8% sobre a remuneração)",
    },
    {
      label: "FGTS 13º (1331)",
      value: payslip.fgts13 != null ? formatBRL(payslip.fgts13) : "—",
      hint: "Informativo — não é desconto",
    },
    {
      label: "Base FGTS (1300)",
      value: payslip.fgtsBase != null ? formatBRL(payslip.fgtsBase) : "—",
    },
    {
      label: "Base FGTS 13º (1301)",
      value: payslip.fgts13Base != null ? formatBRL(payslip.fgts13Base) : "—",
      hint: "Reconcilia a 1ª parcela do 13º no extrato",
    },
    {
      label: "Base INSS (5561/5581)",
      value: payslip.inssBase != null ? formatBRL(payslip.inssBase) : "—",
    },
    {
      label: "Base IR (5501/7521)",
      value: payslip.irBase != null ? formatBRL(payslip.irBase) : "—",
    },
  ];

  const renderRubricRows = (list: PayslipRubricItem[]) =>
    list.map((item) => {
      const law = getLaborLawForRubric(item);
      const isTransfer = item.kind === "TRANSFER";
      return (
        <tr key={`${item.code}-${item.description}`} className="border-t align-top">
          <td className="px-3 py-2 font-mono text-muted-foreground">{item.code}</td>
          <td className="px-3 py-2">
            <div className="flex flex-wrap items-center gap-1 font-medium">
              <span>{item.description}</span>
              {isTransfer ? (
                <Badge variant="secondary" className="text-[9px]">
                  Compensação · TRANSFER
                </Badge>
              ) : null}
            </div>
            {law ? (
              <p
                className="mt-0.5 text-[10px] leading-snug text-muted-foreground"
                title={law.explanation}
                data-testid={`payslip-law-${item.code}`}
              >
                {law.explanation}
              </p>
            ) : null}
          </td>
          <td
            className={
              isTransfer
                ? "whitespace-nowrap px-3 py-2 text-right font-semibold text-violet-600 dark:text-violet-400"
                : "whitespace-nowrap px-3 py-2 text-right font-semibold text-red-600 dark:text-red-400"
            }
          >
            {formatBRL(item.amount)}
          </td>
        </tr>
      );
    });

  return (
    <Card className="border-primary/30" data-testid="payslip-preview">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <Wallet className="size-4 text-primary" /> Quadro detalhado do holerite
              <Badge variant={isProvisional ? "warning" : "success"} data-testid="payslip-status-badge">
                {isProvisional ? (
                  <>
                    <FileWarning className="size-3" /> Provisório
                  </>
                ) : (
                  <>
                    <BadgeCheck className="size-3" /> Definitivo
                  </>
                )}
              </Badge>
              <Badge variant="outline">{isVacation ? "Férias" : "Folha mensal"}</Badge>
            </CardTitle>
            <CardDescription>
              Rubricas extraídas localmente; bases e FGTS ficam fora dos descontos. O adiantamento
              quinzenal é transferência neutra, separado dos descontos efetivos.
            </CardDescription>
          </div>
          <div className="grid gap-1 text-right text-[11px] text-muted-foreground">
            <span className="inline-flex items-center justify-end gap-1">
              <CalendarClock className="size-3" /> Competência (REFERÊNCIA):{" "}
              <strong className="text-foreground">{payslip.referenceLabel ?? payslip.referenceMonth}</strong>
            </span>
            <span>
              Data de pagamento (caixa):{" "}
              <strong className="text-foreground">{isoDate(payslip.payDate)}</strong>
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Vencimentos (bruto)
            </p>
            <p className="mt-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              {formatBRL(gross)}
            </p>
          </div>
          <div
            className="rounded-xl border bg-muted/20 p-3"
            data-testid="payslip-preview-deductions-effective"
          >
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Descontos efetivos
            </p>
            <p className="mt-1 text-sm font-semibold text-red-600 dark:text-red-400">
              {formatBRL(effectiveDeductions)}
            </p>
            <p className="text-[9px] text-muted-foreground">Soma real de EXPENSE</p>
          </div>
          <div
            className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3"
            data-testid="payslip-preview-advance"
          >
            <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              <ArrowLeftRight className="size-3" /> Adiantamento quinzenal
            </p>
            <p className="mt-1 text-sm font-semibold text-violet-600 dark:text-violet-400">
              {formatBRL(advanceTotal)}
            </p>
            <p className="text-[9px] text-muted-foreground">Transferência neutra (TRANSFER)</p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Líquido no fechamento
            </p>
            <p className="mt-1 text-sm font-semibold">{formatBRL(net)}</p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Renda líquida real
            </p>
            <p className="mt-1 text-sm font-semibold">{formatBRL(payslip.netRealIncome ?? 0)}</p>
          </div>
        </div>

        <div
          className={
            closure.balanced
              ? "rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-200"
              : "rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200"
          }
          data-testid="payslip-preview-closure"
        >
          Fechamento contábil: vencimentos {formatBRL(gross)} − descontos efetivos{" "}
          {formatBRL(effectiveDeductions)} − adiantamento {formatBRL(advanceTotal)} ={" "}
          {formatBRL(gross - effectiveDeductions - advanceTotal)}{" "}
          {closure.balanced
            ? "✓ confere com o líquido recebido."
            : `(divergência de ${formatBRL(Math.abs(closure.difference))}).`}
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <div className="overflow-hidden rounded-xl border">
            <div className="border-b bg-emerald-500/5 px-3 py-2">
              <p className="text-xs font-semibold">Receitas / Vencimentos</p>
              <p className="text-[10px] text-muted-foreground">
                Lançadas como entrada na data de pagamento {isoDate(payslip.payDate)}
              </p>
            </div>
            <table className="w-full text-left text-[11px]">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Código</th>
                  <th className="px-3 py-2 font-medium">Descrição</th>
                  <th className="px-3 py-2 text-right font-medium">Qtde</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody>
                {earnings.map((item) => (
                  <tr key={`${item.code}-${item.description}`} className="border-t">
                    <td className="px-3 py-2 font-mono text-muted-foreground">{item.code}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{item.description}</p>
                      {getLaborLawForRubric(item) ? (
                        <p
                          className="text-[10px] leading-snug text-muted-foreground"
                          title={getLaborLawForRubric(item)!.explanation}
                        >
                          {getLaborLawForRubric(item)!.legalBasis}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground">
                      {item.quantity != null ? item.quantity : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatBRL(item.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border">
              <div className="border-b bg-red-500/5 px-3 py-2">
                <p className="text-xs font-semibold">Descontos efetivos com base legal trabalhista</p>
                <p className="text-[10px] text-muted-foreground">
                  Somente rubricas de desconto efetivo (EXPENSE); BASE / OUTROS e adiantamento ficam
                  fora.
                </p>
              </div>
              <div className="scroll-thin max-h-[300px] overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-muted/90 text-[10px] uppercase tracking-wider text-muted-foreground backdrop-blur">
                    <tr>
                      <th className="px-3 py-2 font-medium">Código</th>
                      <th className="px-3 py-2 font-medium">Descrição e base legal</th>
                      <th className="px-3 py-2 text-right font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renderRubricRows(deductionItems)}
                    {deductionItems.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">
                          Nenhum desconto efetivo nesta competência.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={2} className="px-3 py-2 font-medium">
                        Total de descontos efetivos (EXPENSE)
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-red-600 dark:text-red-400">
                        {formatBRL(effectiveDeductions)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-violet-500/30">
              <div className="border-b bg-violet-500/5 px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold">
                  <ArrowLeftRight className="size-3.5 text-violet-500" /> Adiantamento Quinzenal —
                  Transferência neutra
                </p>
                <p className="text-[10px] text-muted-foreground">
                  Já pago no dia 15; lançado como TRANSFER e conciliado com o crédito do extrato.
                </p>
              </div>
              <div className="scroll-thin max-h-[260px] overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-muted/90 text-[10px] uppercase tracking-wider text-muted-foreground backdrop-blur">
                    <tr>
                      <th className="px-3 py-2 font-medium">Código</th>
                      <th className="px-3 py-2 font-medium">Descrição e base legal</th>
                      <th className="px-3 py-2 text-right font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renderRubricRows(transferItems)}
                    {transferItems.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-5 text-center text-muted-foreground">
                          Nenhum adiantamento quinzenal nesta competência.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={2} className="px-3 py-2 font-medium">
                        Total de adiantamento (transferência neutra)
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-violet-600 dark:text-violet-400">
                        {formatBRL(advanceTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border bg-muted/20 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <Scale className="size-3.5 text-primary" /> Indicadores informativos
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {indicators.map((indicator) => (
              <div key={indicator.label} className="rounded-lg border bg-background/60 p-2">
                <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
                  {indicator.label}
                </p>
                <p className="text-xs font-semibold">{indicator.value}</p>
                {indicator.hint ? (
                  <p className="text-[9px] text-muted-foreground">{indicator.hint}</p>
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-lg border bg-background/60 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold">
              <Landmark className="size-3.5 text-primary" /> Contratos de consignado detectados
            </p>
            {loans.length > 0 ? (
              <ul className="mt-1.5 space-y-1 text-[11px]">
                {loans.map((loan) => (
                  <li key={`${loan.bank}-${loan.contractRef}`} className="flex flex-wrap gap-x-3 gap-y-0.5">
                    <span className="font-medium">Banco {loan.bank}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      contrato {loan.contractRef}
                    </span>
                    <span>integral {formatBRL(loan.totalAmount)}</span>
                    <span>descontado {formatBRL(loan.discountedAmount)}</span>
                    <span className="text-muted-foreground">
                      valor devedor informado {formatBRL(loan.outstandingReported)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {isVacation
                  ? "Folha de férias não possui tabela de consignados; contratos ativos são preservados."
                  : "Nenhum contrato de consignado nesta folha."}
              </p>
            )}
            <p className="mt-2 text-[10px] leading-snug text-muted-foreground">
              O número completo do contrato, nome, matrícula, CNPJ, banco/agência/conta são descartados
              no navegador. O “Valor devedor 0,00” do rodapé é apenas o saldo não descontado da parcela
              do mês e nunca zera o saldo total de quitação.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
