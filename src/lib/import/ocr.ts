/**
 * OCR 100% client-side com tesseract.js self-hosted em `/ocr/`.
 *
 * O arquivo original e as imagens renderizadas nunca saem do navegador; o
 * worker, WASM e modelos treinados são servidos exclusivamente pela própria
 * origem (`/ocr/...`), sem CDN de terceiros. Apenas o texto reconhecido é usado
 * localmente pelos parsers.
 */

export type OcrProgress = (message: string, progress: number) => void;

export const OCR_ASSET_BASE = "/ocr";
export const OCR_WORKER_PATH = `${OCR_ASSET_BASE}/worker.min.js`;
export const OCR_CORE_PATH = `${OCR_ASSET_BASE}/tesseract-core-simd-lstm.wasm.js`;
export const OCR_LANG_PATH = OCR_ASSET_BASE;

type TesseractWorker = {
  recognize: (input: File | string) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
};

async function createWorker(onProgress?: OcrProgress): Promise<TesseractWorker> {
  const { createWorker } = await import("tesseract.js");
  return (await createWorker("por+eng", 1, {
    // Caminhos locais/self-hosted — nenhuma requisição a CDNs de terceiros.
    workerPath: OCR_WORKER_PATH,
    corePath: OCR_CORE_PATH,
    langPath: OCR_LANG_PATH,
    workerBlobURL: false,
    gzip: true,
    logger: (message: { status?: string; progress?: number }) => {
      if (onProgress) onProgress(message.status ?? "processando", message.progress ?? 0);
    },
  })) as unknown as TesseractWorker;
}

export async function extractImageText(file: File, onProgress?: OcrProgress): Promise<string> {
  const worker = await createWorker(onProgress);
  try {
    const { data } = await worker.recognize(file);
    return data.text ?? "";
  } finally {
    await worker.terminate();
  }
}

/**
 * Resolução de renderização dos PDFs escaneados antes do OCR local.
 *
 * Extratos bancários usam fonte pequena e colunas numéricas densas; em escala
 * baixa (2x) o tesseract perde pontuação decimal e sufixos C/D, inviabilizando
 * o parsing dos valores. A escala 5 (limitada por OCR_PDF_MAX_DIMENSION para
 * conter memória em páginas grandes) preserva pontuação, sinais e colunas.
 */
export const OCR_PDF_SCALE = 5;
export const OCR_PDF_MAX_DIMENSION = 4400;

export async function extractPdfOcr(
  file: File,
  onProgress?: OcrProgress,
  maxPages = 8,
): Promise<{ text: string; pages: number }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const worker = await createWorker(onProgress);
  const pages: string[] = [];

  try {
    const limit = Math.min(pdf.numPages, maxPages);
    for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const maxSide = Math.max(baseViewport.width, baseViewport.height, 1);
      const scale = Math.min(OCR_PDF_SCALE, OCR_PDF_MAX_DIMENSION / maxSide);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) continue;

      // Fundo branco explícito: evita transparência no PNG entregue ao OCR.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, viewport }).promise;
      const image = canvas.toDataURL("image/png");
      const result = await worker.recognize(image);
      pages.push(result.data.text ?? "");
      onProgress?.(`OCR página ${pageNumber}/${limit}`, (pageNumber / limit) * 0.9 + 0.1);
    }
  } finally {
    await worker.terminate();
  }

  return { text: pages.join("\n"), pages: pdf.numPages };
}
