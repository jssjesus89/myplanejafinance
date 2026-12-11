"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Wand2,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ApiError, postJson } from "@/lib/client";
import { mergeFindings, sanitizeDescription, type RedactionFinding } from "@/lib/sanitizer";
import { categorize } from "@/lib/categorizer";
import { extractInstallment, parseFile } from "@/lib/import/parse";
import type { Category, ImportSource, SanitizedRow } from "@/lib/types";
import { formatBRL, cn } from "@/lib/utils";
import { SENSITIVE_REDACTION_NOTICE } from "@/lib/constants";

type Rule = { merchantKey: string; categorySlug: string; isReimbursable: boolean; hits: number };

type ImportResult = {
  imported: number;
  skipped: number;
  rulesLearned: number;
  message: string;
  errors?: string[];
};

export function ImportWizard({ categories, merchantRules }: { categories: Category[]; merchantRules: Rule[] }) {
  const router = useRouter();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [fileInfo, setFileInfo] = React.useState<{ name: string; size: number } | null>(null);
  const [source, setSource] = React.useState<Exclude<ImportSource, "MANUAL">>("CSV");
  const [rows, setRows] = React.useState<SanitizedRow[]>([]);
  const [findings, setFindings] = React.useState<RedactionFinding[]>([]);
  const [piiRows, setPiiRows] = React.useState(0);
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const [parsing, setParsing] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ImportResult | null>(null);

  const reset = () => {
    setFileInfo(null);
    setRows([]);
    setFindings([]);
    setPiiRows(0);
    setWarnings([]);
    setError(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const processFile = async (file: File) => {
    setError(null);
    setResult(null);
    setParsing(true);
    setFileInfo({ name: file.name, size: file.size });

    try {
      const parsed = await parseFile(file);
      setSource(parsed.source);
      setWarnings(parsed.warnings);

      const redactionResults = [];
      const seen = new Set<string>();
      const sanitizedRows: SanitizedRow[] = [];
      let rowsWithPii = 0;

      for (const raw of parsed.rows) {
        const redaction = sanitizeDescription(raw.description);
        redactionResults.push(redaction);
        if (redaction.hadPII) rowsWithPii += 1;

        if (!redaction.text) continue;

        const key = `${raw.date}|${raw.amount.toFixed(2)}|${redaction.text.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const installment = extractInstallment(raw.description);
        const categorization = categorize({
          description: redaction.text,
          amount: raw.amount,
          merchantRules,
        });

        sanitizedRows.push({
          date: raw.date,
          description: redaction.text,
          amount: raw.amount,
          installmentCurrent: installment.current,
          installmentTotal: installment.total,
          categorySlug: categorization.categorySlug,
          categoryName: categorization.categoryName,
          isReimbursable: categorization.isReimbursable,
          source: parsed.source,
        });
      }

      setRows(sanitizedRows);
      setFindings(mergeFindings(redactionResults));
      setPiiRows(rowsWithPii);

      if (!sanitizedRows.length) {
        setError(
          parsed.warnings[0] ??
            "Nenhum lançamento válido encontrado. Verifique se o arquivo contém data, descrição e valor.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível ler o arquivo.");
      setRows([]);
    } finally {
      setParsing(false);
    }
  };

  const onDrop = (event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const updateRow = (index: number, patch: Partial<SanitizedRow>) => {
    setRows((list) => list.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const submit = async () => {
    if (!rows.length) return;
    setSending(true);
    setError(null);

    // Payload mínimo: nenhum nome de arquivo, CPF, conta, cartão ou texto bruto.
    const payload = {
      source,
      rows: rows.map((row) => ({
        date: row.date,
        description: row.description,
        amount: row.amount,
        installmentCurrent: row.installmentCurrent ?? null,
        installmentTotal: row.installmentTotal ?? null,
        categorySlug: row.categorySlug,
        isReimbursable: row.isReimbursable,
        source,
      })),
    };

    try {
      const data = await postJson<ImportResult>("/api/import", payload);
      setResult(data);
      setRows([]);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível importar os lançamentos.");
    } finally {
      setSending(false);
    }
  };

  const piiTotal = findings.reduce((acc, finding) => acc + finding.count, 0);
  const reimbursableCount = rows.filter((row) => row.isReimbursable).length;
  const total = rows.reduce((acc, row) => acc + row.amount, 0);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Importação privada</h1>
          <Badge variant="success" className="gap-1">
            <LockKeyhole className="size-3" /> zero-document upload
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          CSV, OFX e PDF processados no seu navegador. O arquivo original nunca é enviado ou salvo.
        </p>
      </div>

      <Alert variant="info" title="Como funciona a proteção">
        O parsing acontece localmente (Web Workers / pdf.js). Antes de qualquer requisição, o motor de
        redação remove CPF, CNPJ, agência, conta, cartão, IBAN, chaves Pix, telefone, e-mail, endereço e
        identificadores de contrato. O servidor recebe apenas data, descrição limpa, valor, parcela,
        categoria e flag de reembolso.
      </Alert>

      {result ? (
        <Card className="border-emerald-500/30">
          <CardContent className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-5" />
              </span>
              <div>
                <p className="font-semibold">Importação concluída</p>
                <p className="text-sm text-muted-foreground">{result.message}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {result.rulesLearned} regra(s) de aprendizado salva(s) por estabelecimento.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button asChild variant="outline">
                <Link href="/transacoes">Ver lançamentos</Link>
              </Button>
              <Button onClick={reset}>Importar outro</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {!fileInfo || rows.length === 0 ? (
        <Card>
          <CardContent className="p-5">
            <label
              htmlFor="file-input"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition",
                dragging
                  ? "border-primary bg-primary/5"
                  : "border-border bg-muted/20 hover:border-primary/50 hover:bg-muted/40",
              )}
            >
              <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                {parsing ? <Loader2 className="size-6 animate-spin" /> : <UploadCloud className="size-6" />}
              </span>
              <div>
                <p className="text-sm font-semibold">
                  {parsing ? "Processando no navegador..." : "Arraste seu extrato ou fatura aqui"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  ou clique para escolher · .csv, .ofx, .pdf · até 8 MB
                </p>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <FileSpreadsheet className="size-3" /> CSV
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <FileText className="size-3" /> OFX
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <FileText className="size-3" /> PDF
                </span>
              </div>
              <input
                ref={inputRef}
                id="file-input"
                type="file"
                accept=".csv,.ofx,.pdf,text/csv,application/pdf"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void processFile(file);
                }}
              />
            </label>
            {fileInfo ? (
              <p className="mt-3 text-center text-[11px] text-muted-foreground">
                Arquivo local: <strong>{fileInfo.name}</strong> · {(fileInfo.size / 1024).toFixed(0)} KB · o nome não é enviado.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <Alert variant="destructive" title="Não foi possível continuar">
          {error}
        </Alert>
      ) : null}

      {warnings.length > 0 && rows.length > 0 ? (
        <Alert variant="warning" title="Avisos do parser">
          <ul className="list-inside list-disc space-y-0.5">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {rows.length > 0 ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Linhas sanitizadas</p>
              <p className="mt-1 text-xl font-semibold">{rows.length}</p>
              <p className="text-[10px] text-muted-foreground">fonte {source}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">PII removida</p>
              <p className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400">{piiTotal}</p>
              <p className="text-[10px] text-muted-foreground">{piiRows} linha(s) com dados sensíveis</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Reembolsáveis</p>
              <p className="mt-1 text-xl font-semibold text-sky-600 dark:text-sky-400">{reimbursableCount}</p>
              <p className="text-[10px] text-muted-foreground">Uber / fora da RMSP</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total das despesas</p>
              <p className="mt-1 text-xl font-semibold">{formatBRL(total)}</p>
              <p className="text-[10px] text-muted-foreground">antes do envio</p>
            </Card>
          </div>

          <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                {SENSITIVE_REDACTION_NOTICE}
              </p>
              <p className="mt-1 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                O payload abaixo não contém nome de arquivo, números de conta, CPF/CNPJ, cartão, endereço
                ou texto bruto do documento.
              </p>
            </div>
          </div>

          {findings.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2">
                  <Wand2 className="size-4 text-primary" /> Redações aplicadas
                </CardTitle>
                <CardDescription>Detectadas e mascaradas localmente</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {findings.map((finding) => (
                  <Badge key={finding.type} variant="secondary">
                    {finding.type}: {finding.count}
                  </Badge>
                ))}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>Pré-visualização sanitizada</CardTitle>
                <CardDescription>Revise categorias e flags antes de enviar</CardDescription>
              </div>
              <Badge variant="success">
                <LockKeyhole className="size-3" /> dados limpos
              </Badge>
            </CardHeader>
            <CardContent>
              <div className="scroll-thin max-h-[460px] overflow-auto rounded-xl border">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">Data</th>
                      <th className="px-3 py-2.5 font-medium">Descrição limpa</th>
                      <th className="px-3 py-2.5 font-medium">Categoria</th>
                      <th className="px-3 py-2.5 text-right font-medium">Valor</th>
                      <th className="px-3 py-2.5 font-medium">Reemb.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={`${row.date}-${index}`} className="border-t">
                        <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{row.date}</td>
                        <td className="max-w-[280px] px-3 py-2.5">
                          <p className="truncate font-medium">{row.description}</p>
                          {row.installmentTotal ? (
                            <p className="text-[10px] text-muted-foreground">
                              parcela {row.installmentCurrent}/{row.installmentTotal}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          <Select
                            value={row.categorySlug}
                            onChange={(event) => updateRow(index, { categorySlug: event.target.value })}
                            className="h-8 min-w-[150px] text-[11px]"
                          >
                            {categories.map((category) => (
                              <option key={category.id} value={category.slug}>
                                {category.name}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                          {formatBRL(row.amount)}
                        </td>
                        <td className="px-3 py-2.5">
                          <Switch
                            checked={row.isReimbursable}
                            onCheckedChange={(checked) => updateRow(index, { isReimbursable: checked })}
                            label="Reembolsável"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button variant="ghost" onClick={reset} className="text-muted-foreground">
                  <Trash2 className="size-4" /> Descartar arquivo
                </Button>
                <Button size="lg" onClick={submit} disabled={sending}>
                  {sending ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                  {sending ? "Enviando dados limpos..." : `Enviar ${rows.length} lançamento(s) sanitizado(s)`}
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
