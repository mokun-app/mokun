/**
 * Minimal PDF writer for document-plane fixtures: positioned Helvetica text
 * (WinAnsi) and optional full-page JPEG images (scanned-page simulation).
 * Deterministic bytes, correct xref — enough for pdfjs and gs.
 */

export interface PdfTextRun {
  x: number;
  y: number;
  size?: number;
  text: string;
}

export interface PdfPageSpec {
  width?: number;
  height?: number;
  texts?: PdfTextRun[];
  /** JPEG bytes drawn over the whole page (image-only page when no texts). */
  jpeg?: { bytes: Buffer; width: number; height: number };
  /** AcroForm fields on this page (text fields and checkboxes). */
  fields?: PdfFieldSpec[];
}

export interface PdfFieldSpec {
  name: string;
  kind: "text" | "checkbox";
  /** [x1, y1, x2, y2] in page points. */
  rect: [number, number, number, number];
  value?: string;
  checked?: boolean;
}

/** WinAnsi-escape a string for a PDF literal. */
function pdfString(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (ch === "(" || ch === ")" || ch === "\\") out += `\\${ch}`;
    else if (code >= 32 && code < 127) out += ch;
    else if (code === 0x20ac)
      out += "\\200"; // €
    else if (code >= 160 && code <= 255) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += "?";
  }
  return `(${out})`;
}

type AddObject = (body: string | Buffer) => number;

/** The image XObject of a full-page JPEG. */
function addImageObject(add: AddObject, jpeg: NonNullable<PdfPageSpec["jpeg"]>): number {
  const header = `<< /Type /XObject /Subtype /Image /Width ${jpeg.width} /Height ${jpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.bytes.length} >>\nstream\n`;
  return add(
    Buffer.concat([Buffer.from(header, "latin1"), jpeg.bytes, Buffer.from("\nendstream", "latin1")])
  );
}

/** The widget annotations of a page's AcroForm fields. */
function addFieldAnnotations(add: AddObject, fields: PdfFieldSpec[], pageId: number): number[] {
  const annots: number[] = [];
  for (const field of fields) {
    const rect = `/Rect [${field.rect.join(" ")}]`;
    if (field.kind === "text") {
      annots.push(
        add(
          `<< /Type /Annot /Subtype /Widget /FT /Tx /T ${pdfString(field.name)} /V ${pdfString(field.value ?? "")} /DA (/F1 10 Tf 0 g) ${rect} /P ${pageId} 0 R /F 4 >>`
        )
      );
    } else {
      const on = add(
        "<< /Type /XObject /Subtype /Form /BBox [0 0 12 12] /Length 0 >>\nstream\n\nendstream"
      );
      const off = add(
        "<< /Type /XObject /Subtype /Form /BBox [0 0 12 12] /Length 0 >>\nstream\n\nendstream"
      );
      const state = field.checked ? "/Yes" : "/Off";
      annots.push(
        add(
          `<< /Type /Annot /Subtype /Widget /FT /Btn /T ${pdfString(field.name)} /V ${state} /AS ${state} /AP << /N << /Yes ${on} 0 R /Off ${off} 0 R >> >> ${rect} /P ${pageId} 0 R /F 4 >>`
        )
      );
    }
  }
  return annots;
}

/** Header, numbered objects, xref table and trailer. */
function serializePdf(objects: Array<string | Buffer>, catalog: number): Buffer {
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let offset = chunks[0]!.length;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(offset);
    const head = Buffer.from(`${i + 1} 0 obj\n`, "latin1");
    const payload = typeof body === "string" ? Buffer.from(body, "latin1") : body;
    const tail = Buffer.from("\nendobj\n", "latin1");
    chunks.push(head, payload, tail);
    offset += head.length + payload.length + tail.length;
  });
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>`,
    "startxref",
    String(offset),
    "%%EOF"
  ].join("\n");
  chunks.push(Buffer.from(`${xref}\n`, "latin1"));
  return Buffer.concat(chunks);
}

export function buildMinimalPdf(pages: PdfPageSpec[]): Buffer {
  const objects: Array<string | Buffer> = [];
  const add = (body: string | Buffer): number => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add("");
  const pagesObj = add("");
  const font = add(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
  );
  const pageIds: number[] = [];
  const fieldIds: number[] = [];
  for (const page of pages) {
    const pageId = add("");
    const width = page.width ?? 612;
    const height = page.height ?? 792;
    const image = page.jpeg ? addImageObject(add, page.jpeg) : null;
    const ops: string[] = [];
    if (image !== null) ops.push(`q ${width} 0 0 ${height} 0 0 cm /Im1 Do Q`);
    for (const run of page.texts ?? []) {
      ops.push(`BT /F1 ${run.size ?? 10} Tf ${run.x} ${run.y} Td ${pdfString(run.text)} Tj ET`);
    }
    const content = ops.join("\n");
    const contentId = add(
      `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`
    );
    const xobject = image !== null ? ` /XObject << /Im1 ${image} 0 R >>` : "";
    const annots = addFieldAnnotations(add, page.fields ?? [], pageId);
    fieldIds.push(...annots);
    const annotsEntry = annots.length
      ? ` /Annots [${annots.map((id) => `${id} 0 R`).join(" ")}]`
      : "";
    objects[pageId - 1] =
      `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${font} 0 R >>${xobject} >> /Contents ${contentId} 0 R${annotsEntry} >>`;
    pageIds.push(pageId);
  }
  const acroForm = fieldIds.length
    ? ` /AcroForm << /Fields [${fieldIds.map((id) => `${id} 0 R`).join(" ")}] /DR << /Font << /F1 ${font} 0 R >> >> /DA (/F1 10 Tf 0 g) >>`
    : "";
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R${acroForm} >>`;
  objects[pagesObj - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  return serializePdf(objects, catalog);
}
