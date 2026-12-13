/**
 * Minimal PDF writer: one JPEG page image per page (DCTDecode), page size in
 * points from the image aspect. Enough for "one frame per page" handouts,
 * with no library and identical output in every host. Pure — no DOM.
 */

export interface PdfPage {
  /** JPEG file bytes. */
  jpeg: Uint8Array;
  /** Pixel size of the JPEG. */
  width: number;
  height: number;
  /** Page size in points (1/72 in). */
  pageWidth: number;
  pageHeight: number;
}

const encoder = new TextEncoder();

export function buildPdf(pages: PdfPage[], title = "Whiteboard"): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string | Uint8Array[], dictionary?: string) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    if (typeof body === "string") push(body);
    else {
      push(dictionary ?? "");
      for (const part of body) push(part);
    }
    push("\nendobj\n");
  };

  push("%PDF-1.4\n%âãÏÓ\n");
  // 1 catalog, 2 pages, 3 info; then per page: page, content, image.
  const pageIds = pages.map((_, index) => 4 + index * 3);
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(
    2,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`
  );
  const safeTitle = title.replace(/[\\()]/g, (char) => `\\${char}`).replace(/[^\x20-\x7e]/g, "?");
  object(3, `<< /Title (${safeTitle}) /Producer (Mokun whiteboard) >>`);
  pages.forEach((page, index) => {
    const pageId = pageIds[index]!;
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const w = page.pageWidth.toFixed(2);
    const h = page.pageHeight.toFixed(2);
    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${index} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    const stream = `q ${w} 0 0 ${h} 0 0 cm /Im${index} Do Q`;
    object(contentId, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    object(
      imageId,
      [page.jpeg, encoder.encode("\nendstream")],
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`
    );
  });
  const xref = length;
  const count = 4 + pages.length * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id += 1)
    push(`${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(binary);
}
