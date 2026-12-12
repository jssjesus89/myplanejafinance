"use client";

import * as React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    // Log estruturado no cliente; nunca inclui dados financeiros do usuário.
    console.error(
      JSON.stringify({
        level: "error",
        event: "ui.global_error",
        digest: error.digest ?? null,
        message: error.message,
        at: new Date().toISOString(),
      }),
    );
  }, [error]);

  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-6 px-6 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-red-100 text-red-600">
            <AlertTriangle className="size-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold">Algo saiu do previsto</h1>
            <p className="text-sm text-slate-600">
              O erro foi registrado sem dados pessoais. Tente recarregar a página. Se persistir, abra uma
              issue em github.com/jssjesus89/myplanejafinance/issues.
            </p>
            {error.digest ? (
              <p className="text-xs text-slate-500">
                Referência: <code>{error.digest}</code>
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <RefreshCw className="size-4" /> Tentar novamente
          </button>
        </main>
      </body>
    </html>
  );
}
