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
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) continue;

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
