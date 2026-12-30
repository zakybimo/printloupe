import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { init } from '@embedpdf/pdfium';
import type { Box } from '../core/types.js';
import type { Raster } from './raster.js';

type Pdfium = Awaited<ReturnType<typeof init>>;
type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

/** A filled vector shape, in points from the top left of its page. */
export interface Fill extends Box {
  color: number;
}

const PATH = 2;
const FORM = 5;
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const FLAGS = { annotations: 0x01, rgbaOrder: 0x10 };

export class PdfEngine {
  private constructor(private readonly pdfium: Pdfium) {}

  static async create(): Promise<PdfEngine> {
    const wasm = await readFile(fileURLToPath(import.meta.resolve('@embedpdf/pdfium/pdfium.wasm')));
    const pdfium = await init({ wasmBinary: new Uint8Array(wasm).buffer });
    pdfium.PDFiumExt_Init();
    return new PdfEngine(pdfium);
  }

  pageSizes(pdf: Uint8Array): { width: number; height: number }[] {
    return this.withDocument(pdf, (doc) =>
      this.eachPage(doc, (page) => ({
        width: this.pdfium.FPDF_GetPageWidthF(page),
        height: this.pdfium.FPDF_GetPageHeightF(page),
      })),
    );
  }

  /** Renders one page, counting from 1. A scale of 1 gives one pixel per point. */
  rasterize(pdf: Uint8Array, pageNumber: number, scale: number): Raster {
    const { pdfium } = this;
    return this.withDocument(pdf, (doc) =>
      this.withPage(doc, pageNumber - 1, (page) => {
        const width = Math.max(1, Math.round(pdfium.FPDF_GetPageWidthF(page) * scale));
        const height = Math.max(1, Math.round(pdfium.FPDF_GetPageHeightF(page) * scale));
        const bytes = width * height * 4;
        return this.withMemory(bytes, (pixels) => {
          const bitmap = pdfium.FPDFBitmap_CreateEx(width, height, 4, pixels, width * 4);
          try {
            pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
            pdfium.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, FLAGS.annotations | FLAGS.rgbaOrder);
            return { width, height, data: this.heap().slice(pixels, pixels + bytes) };
          } finally {
            pdfium.FPDFBitmap_Destroy(bitmap);
          }
        });
      }),
    );
  }

  /** Every filled path on every page, with nested form objects flattened. */
  fills(pdf: Uint8Array): Fill[][] {
    const { pdfium } = this;
    return this.withDocument(pdf, (doc) =>
      this.withMemory(64, (scratch) =>
        this.eachPage(doc, (page) => {
          const fills: Fill[] = [];
          const pageHeight = pdfium.FPDF_GetPageHeightF(page);
          const visit = (object: number, outer: Matrix) => {
            const type = pdfium.FPDFPageObj_GetType(object);
            if (type === FORM) {
              pdfium.FPDFPageObj_GetMatrix(object, scratch);
              const matrix = multiply(this.floats(scratch, 6) as unknown as Matrix, outer);
              const count = pdfium.FPDFFormObj_CountObjects(object);
              for (let i = 0; i < count; i++) visit(pdfium.FPDFFormObj_GetObject(object, i), matrix);
            } else if (type === PATH) {
              const color = this.fillColor(object, scratch);
              if (pdfium.FPDFPageObj_GetBounds(object, scratch, scratch + 4, scratch + 8, scratch + 12)) {
                const [left, bottom, right, top] = this.floats(scratch, 4) as [number, number, number, number];
                fills.push({ color, ...toTopLeft(transform(outer, left, bottom, right, top), pageHeight) });
              }
            }
          };
          const count = pdfium.FPDFPage_CountObjects(page);
          for (let i = 0; i < count; i++) visit(pdfium.FPDFPage_GetObject(page, i), IDENTITY);
          return fills;
        }),
      ),
    );
  }

  private fillColor(object: number, scratch: number): number {
    this.pdfium.FPDFPageObj_GetFillColor(object, scratch, scratch + 4, scratch + 8, scratch + 12);
    const view = new Uint32Array(this.heap().buffer, scratch, 3);
    return (view[0]! << 16) | (view[1]! << 8) | view[2]!;
  }

  private floats(pointer: number, count: number): number[] {
    return [...new Float32Array(this.heap().buffer, pointer, count)];
  }

  /** Read on every use: growing the WebAssembly memory detaches older views. */
  private heap(): Uint8Array {
    return (this.pdfium.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8;
  }

  private withMemory<T>(bytes: number, use: (pointer: number) => T): T {
    const { malloc, free } = this.pdfium.pdfium.wasmExports;
    const pointer = malloc(bytes);
    if (!pointer) throw new Error(`PDFium could not allocate ${bytes} bytes.`);
    try {
      return use(pointer);
    } finally {
      free(pointer);
    }
  }

  private withDocument<T>(pdf: Uint8Array, use: (doc: number) => T): T {
    return this.withMemory(pdf.length, (pointer) => {
      this.heap().set(pdf, pointer);
      const doc = this.pdfium.FPDF_LoadMemDocument(pointer, pdf.length, '');
      if (!doc) throw new Error(`PDFium could not open the document (code ${this.pdfium.FPDF_GetLastError()}).`);
      try {
        return use(doc);
      } finally {
        this.pdfium.FPDF_CloseDocument(doc);
      }
    });
  }

  private withPage<T>(doc: number, index: number, use: (page: number) => T): T {
    const page = this.pdfium.FPDF_LoadPage(doc, index);
    if (!page) throw new RangeError(`The document has no page ${index + 1}.`);
    try {
      return use(page);
    } finally {
      this.pdfium.FPDF_ClosePage(page);
    }
  }

  private eachPage<T>(doc: number, use: (page: number) => T): T[] {
    return Array.from({ length: this.pdfium.FPDF_GetPageCount(doc) }, (_, i) => this.withPage(doc, i, use));
  }
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

function transform(m: Matrix, left: number, bottom: number, right: number, top: number) {
  const xs = [left, right].flatMap((x) => [bottom, top].map((y) => m[0] * x + m[2] * y + m[4]));
  const ys = [left, right].flatMap((x) => [bottom, top].map((y) => m[1] * x + m[3] * y + m[5]));
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}

function toTopLeft(edges: ReturnType<typeof transform>, pageHeight: number): Box {
  return {
    x: edges.left,
    y: pageHeight - edges.top,
    width: edges.right - edges.left,
    height: edges.top - edges.bottom,
  };
}
