import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { say } from "./say";

// This file is large, so load it only when someone opens or uploads a PDF: import("./pdf").
GlobalWorkerOptions.workerSrc = worker;
/** Copied here by vite.config.ts, for scanned pages and for PDFs that don't carry their own fonts. */
const HELPERS = { wasmUrl: "/pdf/wasm/", standardFontDataUrl: "/pdf/standard_fonts/" };

export type Pdf = PDFDocumentProxy;
export const openPdf = (from: { url: string } | { data: ArrayBuffer }): Promise<Pdf> => getDocument({ ...from, ...HELPERS }).promise;

/** Draws a page as wide as asked, in real pixels. */
export async function drawPage(pdf: Pdf, number: number, width: number): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(number);
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

/** The first page as a picture, to use as a cover. */
export async function firstPage(file: File): Promise<Blob> {
  const pdf = await openPdf({ data: await file.arrayBuffer() });
  try {
    const canvas = await drawPage(pdf, 1, 600);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(say`No picture`))), "image/jpeg", 0.85));
  } finally {
    await pdf.loadingTask.destroy();
  }
}
