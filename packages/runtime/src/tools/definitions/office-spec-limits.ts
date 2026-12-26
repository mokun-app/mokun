/**
 * One limit table for Office renderers. Handlers and fidelity reports read
 * from here — do not sprinkle per-tool caps.
 *
 * Caps are for local-model tool-call size and renderer sanity, not Excel's
 * million-row ceiling. Incremental `mode: "append"` is how large artifacts
 * grow past one call.
 *
 * JSON Schema copies must go through `jsonSchemaMaxItems` in
 * `provider/strict-tools.ts`. llama.cpp compiles
 * `maxItems`/`maxLength` into GBNF `{0,n}` and rejects n ≥ 2000, which 400s
 * the entire tool-call request — not just the oversized field.
 */

export const OFFICE_LIMITS = {
  docxBlocks: 500,
  docxBullets: 200,
  docxParagraphChars: 16_000,
  xlsxSheets: 50,
  xlsxRows: 10_000,
  xlsxColumns: 100,
  pptxSlides: 100,
  pptxBullets: 40,
  pptxTextBoxes: 12
} as const;
