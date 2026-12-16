import Link from "next/link";
import {
  ArrowLeftRight,
  BadgeCheck,
  CalendarClock,
  FileWarning,
  Landmark,
  ReceiptText,
  Scale,
  UploadCloud,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { getLaborLawForRubric } from "@/lib/finance/labor-law";
import {
  payslipClosureCheck,
  summarizePayslipItems,
} from "@/lib/finance/payslip";
import type { Payslip, PayslipItem } from "@/lib/types";
import { cn, formatBRL, formatPercent } from "@/lib/utils";

const round2 = (value: number) => Number(value.toFixed(2));

function isoDate(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function sumByLaw(items: PayslipItem[], lawKey: string) {
  return round2(
    items
      .filter((item) => getLaborLawForRubric(item)?.key === lawKey)
      .reduce((acc, item) => acc + item.amount, 0),
  );
}

export function PayslipPanel({
  payslip,
  emptyMessage,
}: {
  payslip: Payslip | null;
  emptyMessage?: string;
}) {
  if (!payslip) {
    return (
      <Card data-testid="payslip-empty">
        <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Wallet className="size-6" />
          </span>
          <div>
            <p className="font-semibold">
              {emptyMessage ? "Nenhum holerite nesta competência" : "Nenhum holerite importado"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground" data-testid="payslip-empty-message">
              {emptyMessage ??
                "Importe um Demonstrativo de Pagamento (mensal ou de férias) para ver vencimentos, descontos com base legal trabalhista, FGTS e indicadores."}
            </p>
          </div>
          <Button asChild>
            <Link href="/importar">
              Importar holerite <ReceiptText className="size-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const earnings = payslip.items.filter((item) => item.kind === "EARNING");
  const deductionItems = payslip.items.filter((item) => item.kind === "DEDUCTION");
  const transferItems = payslip.items.filter((item) => item.kind === "TRANSFER");
  const hasItems = payslip.items.length > 0;
  const summary = summarizePayslipItems(payslip.items);

  const gross = payslip.grossTotal;
  const effectiveDeductions = hasItems ? summary.effectiveDeductions : payslip.deductionsTotal;
  const advanceTotal = hasItems ? summary.advanceTotal : 0;
  const net = payslip.netTotal;
  const closure = hasItems
    ? payslipClosureCheck({
        grossTotal: gross,
        effectiveDeductions,
        advanceTotal,
        netTotal: net,
      })
    : null;
  const inssTotal = payslip.inssTotal ?? sumByLaw(deductionItems, "INSS");
  const irrfTotal = payslip.irrfTotal ?? sumByLaw(deductionItems, "IRRF");
  const taxLoad = gross > 0 ? (inssTotal + irrfTotal) / gross : 0;
  const consignado = payslip.consignadoTotal ?? 0;
  const consignadoShare = gross > 0 ? consignado / gross : 0;
  const legalMargin = 0.35;
  const marginAvailable = round2(Math.max(0, gross * legalMargin - consignado));
  const marginUsage =
    legalMargin > 0 ? Math.min(100, Math.max(0, (consignadoShare / legalMargin) * 100)) : 0;
  const fgtsMonth = payslip.fgtsMonth ?? 0;
  const fgts13 = payslip.fgts13 ?? 0;
  const fgtsTotal = round2(fgtsMonth + fgts13);
  const isProvisional = payslip.isProvisional;
  const isVacation = payslip.kind === "VACATION";

  return (
    <div className="space-y-4" data-testid="payslip-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight">Visão de Holerite</h2>
            <Badge variant={isProvisional ? "warning" : "success"} data-testid="payslip-panel-status">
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
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Competência <strong className="text-foreground">{payslip.referenceLabel ?? payslip.referenceMonth}</strong>{" "}
            · pagamento em{" "}
            <strong className="text-foreground">{isoDate(payslip.payDate)}</strong> · entradas lançadas
            na data de caixa.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/importar">
            <UploadCloud className="size-4" /> Importar outro holerite
          </Link>
        </Button>
      </div>

      {isProvisional ? (
        <Alert variant="warning" title="Demonstrativo provisório">
          Este holerite é provisório. Ao importar o demonstrativo definitivo da mesma competência e
          tipo ({payslip.referenceMonth} · {isVacation ? "férias" : "folha mensal"}), ele será
          substituído automaticamente sem duplicar lançamentos. Os valores podem sofrer alterações
          até o fechamento definitivo da folha.
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5" data-testid="payslip-gross">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Wallet className="size-3.5 text-emerald-500" /> Salário bruto (vencimentos)
          </div>
          <p className="mt-1.5 text-xl font-semibold text-emerald-600 dark:text-emerald-400">
            {formatBRL(gross)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {earnings.length} rubrica(s) de vencimento · competência{" "}
            {payslip.referenceLabel ?? payslip.referenceMonth}
          </p>
        </Card>

        <Card className="p-5" data-testid="payslip-deductions">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ReceiptText className="size-3.5 text-red-500" /> Descontos efetivos
          </div>
          <p className="mt-1.5 text-xl font-semibold text-red-600 dark:text-red-400">
            {formatBRL(effectiveDeductions)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            INSS, IRRF, consignado, assistência médica e vale — soma real de despesas (EXPENSE).
            Bases e FGTS ficam fora do total.
          </p>
        </Card>

        <Card className="border-violet-500/30 bg-violet-500/5 p-5" data-testid="payslip-advance">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ArrowLeftRight className="size-3.5 text-violet-500" /> Adiantamento quinzenal
          </div>
          <p className="mt-1.5 text-xl font-semibold text-violet-600 dark:text-violet-400">
            {formatBRL(advanceTotal)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            Já pago no dia 15 — Transferência neutra (TRANSFER). Não é desconto efetivo nem renda
            extra; compensa o crédito do extrato.
          </p>
        </Card>

        <Card className="p-5" data-testid="payslip-net">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <BadgeCheck className="size-3.5 text-primary" /> Líquido recebido no fechamento
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatBRL(net)}</p>
          <p className="text-[10px] text-muted-foreground">
            Data de caixa (pagamento): {isoDate(payslip.payDate)}
          </p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Card className="p-5" data-testid="payslip-fgts">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Landmark className="size-3.5 text-sky-500" /> FGTS depositado (8% — informativo)
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatBRL(fgtsTotal)}</p>
          <p className="text-[10px] text-muted-foreground">
            Mês {formatBRL(fgtsMonth)}
            {fgts13 > 0 ? ` · 13º ${formatBRL(fgts13)}` : ""}
            {payslip.fgtsBase != null ? ` · base ${formatBRL(payslip.fgtsBase)}` : ""} — não é
            desconto do empregado.
          </p>
        </Card>

        <Card className="p-5" data-testid="payslip-tax-load">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Scale className="size-3.5 text-amber-500" /> Carga tributária efetiva (INSS + IRRF %)
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatPercent(taxLoad)}</p>
          <p className="text-[10px] text-muted-foreground">
            INSS {formatBRL(inssTotal)} + IRRF {formatBRL(irrfTotal)} sobre {formatBRL(gross)}
          </p>
        </Card>

        <Card className="p-5" data-testid="payslip-consignado">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Wallet className="size-3.5 text-violet-500" /> Comprometimento consignável (% da margem
            legal)
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatPercent(consignadoShare)}</p>
          <Progress
            value={marginUsage}
            className="mt-2 h-1.5"
            indicatorClassName={
              consignadoShare > legalMargin
                ? "bg-red-500"
                : marginUsage > 70
                  ? "bg-amber-500"
                  : "bg-emerald-500"
            }
          />
          <p className="mt-1 text-[10px] text-muted-foreground">
            Consignado {formatBRL(consignado)} · margem legal de 35% · disponível{" "}
            {formatBRL(marginAvailable)} ({formatPercent(consignadoShare / legalMargin)} da margem)
          </p>
        </Card>
      </div>

      {closure ? (
        <div
          data-testid="payslip-closure"
          className={cn(
            "flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[11px]",
            closure.balanced
              ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-200"
              : "border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-200",
          )}
        >
          <BadgeCheck className="size-3.5 shrink-0" />
          <span>
            Fechamento contábil: vencimentos {formatBRL(gross)} − descontos efetivos{" "}
            {formatBRL(effectiveDeductions)} − adiantamento {formatBRL(advanceTotal)} ={" "}
            {formatBRL(round2(gross - effectiveDeductions - advanceTotal))}{" "}
            {closure.balanced
              ? "✓ confere com o líquido recebido no fechamento."
              : `(divergência de ${formatBRL(Math.abs(closure.difference))} em relação ao líquido ${formatBRL(net)}).`}
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="size-4 text-emerald-500" /> Receitas / Vencimentos
            </CardTitle>
            <CardDescription>
              Todas as rubricas de vencimento lançadas como entrada em {isoDate(payslip.payDate)}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="scroll-thin overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-muted/60">
                  <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2.5 font-medium">Código</th>
                    <th className="px-3 py-2.5 font-medium">Descrição</th>
                    <th className="px-3 py-2.5 text-right font-medium">Qtde</th>
                    <th className="px-3 py-2.5 font-medium">Base legal (leis do trabalho)</th>
                    <th className="px-3 py-2.5 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {earnings.map((item) => {
                    const law = getLaborLawForRubric(item);
                    return (
                      <tr key={`${item.code}-${item.description}`} className="border-t" data-testid={`payslip-row-${item.code}`}>
                        <td className="px-3 py-2.5 font-mono text-muted-foreground">{item.code}</td>
                        <td className="px-3 py-2.5 font-medium">{item.description}</td>
                        <td className="px-3 py-2.5 text-right text-muted-foreground">
                          {item.quantity != null ? item.quantity : "—"}
                        </td>
                        <td className="max-w-[280px] px-3 py-2.5 text-[10px] leading-snug text-muted-foreground">
                          {law ? (
                            <span title={law.explanation}>{law.explanation}</span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatBRL(item.amount)}
                        </td>
                      </tr>
                    );
                  })}
                  {earnings.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                        Nenhuma rubrica de vencimento encontrada.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                <tfoot className="bg-muted/40">
                  <tr className="border-t text-[11px]">
                    <td colSpan={4} className="px-3 py-2.5 font-medium">
                      Total de vencimentos (salário bruto)
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatBRL(gross)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card data-testid="payslip-deductions-card">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ReceiptText className="size-4 text-red-500" /> Descontos efetivos e base legal
              </CardTitle>
              <CardDescription>
                Somente rubricas de desconto efetivo (EXPENSE); adiantamento, bases, FGTS e INSS
                patronal não entram aqui.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="scroll-thin overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">Código</th>
                      <th className="px-3 py-2.5 font-medium">Descrição</th>
                      <th className="px-3 py-2.5 font-medium">Fundamento legal trabalhista</th>
                      <th className="px-3 py-2.5 text-right font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deductionItems.map((item) => {
                      const law = getLaborLawForRubric(item);
                      return (
                        <tr key={`${item.code}-${item.description}`} className="border-t align-top" data-testid={`payslip-row-${item.code}`}>
                          <td className="px-3 py-2.5 font-mono text-muted-foreground">{item.code}</td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1 font-medium">
                              <span>{item.description}</span>
                            </div>
                            {law ? (
                              <p className="mt-0.5 text-[10px] font-medium text-primary/80" title={law.legalBasis}>
                                {law.title}
                              </p>
                            ) : null}
                          </td>
                          <td className="max-w-[280px] px-3 py-2.5 text-[10px] leading-snug text-muted-foreground">
                            {law ? <span title={law.explanation}>{law.explanation}</span> : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-red-600 dark:text-red-400">
                            {formatBRL(item.amount)}
                          </td>
                        </tr>
                      );
                    })}
                    {deductionItems.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">
                          Nenhum desconto efetivo nesta competência.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={3} className="px-3 py-2.5 font-medium">
                        Total de descontos efetivos (EXPENSE)
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-red-600 dark:text-red-400" data-testid="payslip-effective-deductions-total">
                        {formatBRL(effectiveDeductions)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-violet-500/30" data-testid="payslip-advance-card">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ArrowLeftRight className="size-4 text-violet-500" /> Adiantamento Quinzenal
                (Transferência neutra)
              </CardTitle>
              <CardDescription>
                Já pago no dia 15 — lançado como TRANSFER. Não é desconto efetivo nem renda extra;
                compensa o crédito do extrato bancário.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="scroll-thin overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">Código</th>
                      <th className="px-3 py-2.5 font-medium">Descrição</th>
                      <th className="px-3 py-2.5 font-medium">Fundamento legal trabalhista</th>
                      <th className="px-3 py-2.5 text-right font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transferItems.map((item) => {
                      const law = getLaborLawForRubric(item);
                      return (
                        <tr key={`${item.code}-${item.description}`} className="border-t align-top" data-testid={`payslip-row-${item.code}`}>
                          <td className="px-3 py-2.5 font-mono text-muted-foreground">{item.code}</td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1 font-medium">
                              <span>{item.description}</span>
                              <Badge variant="secondary" className="text-[9px]">
                                Compensação · TRANSFER
                              </Badge>
                            </div>
                            {law ? (
                              <p className="mt-0.5 text-[10px] font-medium text-primary/80" title={law.legalBasis}>
                                {law.title}
                              </p>
                            ) : null}
                          </td>
                          <td className="max-w-[280px] px-3 py-2.5 text-[10px] leading-snug text-muted-foreground">
                            {law ? <span title={law.explanation}>{law.explanation}</span> : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-violet-600 dark:text-violet-400">
                            {formatBRL(item.amount)}
                          </td>
                        </tr>
                      );
                    })}
                    {transferItems.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                          Nenhum adiantamento quinzenal nesta competência.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={3} className="px-3 py-2.5 font-medium">
                        Total de adiantamento (transferência neutra)
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-violet-600 dark:text-violet-400" data-testid="payslip-advance-total">
                        {formatBRL(advanceTotal)}
                      </td>
                    </tr>
                    <tr className="border-t text-[10px] text-muted-foreground">
                      <td colSpan={3} className="px-3 py-2 font-medium">
                        Retenções totais no demonstrativo (descontos efetivos + adiantamento)
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-foreground">
                        {formatBRL(payslip.deductionsTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card data-testid="payslip-indicators">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Scale className="size-4 text-primary" /> Indicadores informativos do holerite
          </CardTitle>
          <CardDescription>
            Bases de cálculo, FGTS e contratos de consignado detectados (sem dados pessoais).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "FGTS do mês (1330)", value: payslip.fgtsMonth },
              { label: "FGTS 13º (1331)", value: payslip.fgts13 },
              { label: "Base FGTS (1300)", value: payslip.fgtsBase },
              { label: "Base FGTS 13º (1301)", value: payslip.fgts13Base },
              { label: "Base INSS (5561/5581)", value: payslip.inssBase },
              { label: "Base IR (5501/7521)", value: payslip.irBase },
            ].map((indicator) => (
              <div key={indicator.label} className="rounded-xl border bg-muted/20 p-3">
                <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
                  {indicator.label}
                </p>
                <p className="mt-1 text-sm font-semibold">
                  {indicator.value != null ? formatBRL(indicator.value) : "—"}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border p-3">
            <p className="text-xs font-semibold">Contratos de consignado detectados</p>
            {payslip.loans.length > 0 ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-[11px]">
                  <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 font-medium">Banco</th>
                      <th className="py-1.5 font-medium">Ref. do contrato (hash)</th>
                      <th className="py-1.5 text-right font-medium">Valor integral</th>
                      <th className="py-1.5 text-right font-medium">Valor descontado</th>
                      <th className="py-1.5 text-right font-medium">Valor devedor informado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payslip.loans.map((loan) => (
                      <tr key={`${loan.bank}-${loan.contractRef}`} className="border-t">
                        <td className="py-2 font-medium">Banco {loan.bank}</td>
                        <td className="py-2 font-mono text-[10px] text-muted-foreground">
                          {loan.contractRef}
                        </td>
                        <td className="py-2 text-right">{formatBRL(loan.totalAmount)}</td>
                        <td className="py-2 text-right font-semibold">
                          {formatBRL(loan.discountedAmount)}
                        </td>
                        <td className="py-2 text-right text-muted-foreground">
                          {formatBRL(loan.outstandingReported)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {isVacation
                  ? "Folha de férias sem tabela de consignados; contratos ativos são preservados."
                  : "Nenhum contrato de consignado nesta folha."}
              </p>
            )}
            <p className="mt-2 text-[10px] leading-snug text-muted-foreground">
              O “Valor devedor 0,00” do rodapé representa apenas o saldo não descontado da parcela do
              mês e nunca zera o saldo total de quitação. O número completo do contrato é substituído
              por um hash estável antes de sair do navegador; quando uma folha deixa de listar um
              contrato antigo, ele é marcado como encerrado/refinanciado.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
