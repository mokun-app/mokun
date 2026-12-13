/**
 * Shared ambient types for `@excel.js/exceljs` (maintained exceljs fork).
 * The fork ships `index.d.ts` but its package.json `exports` map has no
 * `types` condition, so TypeScript cannot resolve the published types through
 * the exports map (TS7016). This shim declares the module surface call sites
 * rely on, plus the CJS-interop `default` export used via `mod.default ?? mod`.
 *
 * Shapes verified against @excel.js/exceljs@0.15.0 at runtime.
 */

declare module "@excel.js/exceljs" {
  export interface ExcelJsCell {
    address: string;
    row: number;
    column: number;
    type: number;
    value: unknown;
    text: string;
    formula?: string;
    result?: unknown;
    font?: Record<string, unknown> | null;
    border?: Record<string, unknown> | null;
    fill?: Record<string, unknown> | null;
    alignment?: Record<string, unknown> | null;
    numFmt?: string | null;
    note?: unknown;
    dataValidation?: Record<string, unknown>;
    style?: unknown;
    readonly isHyperlink?: boolean;
    hyperlink?: string | { text: string; hyperlink: string };
    model?: Record<string, unknown>;
  }

  export interface ExcelJsRow {
    readonly number: number;
    readonly cellCount: number;
    readonly values: unknown[];
    height?: number;
    getCell(column: number | string): ExcelJsCell;
    eachCell(iteratee: (cell: ExcelJsCell, colNumber: number) => void): void;
    eachCell(
      options: { includeEmpty?: boolean },
      iteratee: (cell: ExcelJsCell, colNumber: number) => void
    ): void;
    addPageBreak(newPageBreak?: unknown): void;
    commit(): void;
  }

  export interface ExcelJsColumn {
    readonly number: number;
    width?: number;
    header?: string;
    eachCell(iteratee: (cell: ExcelJsCell, colNumber: number) => void): void;
  }

  export interface ExcelJsWorksheet {
    /** Writable: renaming a sheet assigns it. */
    name: string;
    readonly id: number;
    readonly rowCount: number;
    readonly columnCount: number;
    readonly rowLast?: number;
    readonly columnLast?: number;
    readonly rows: ExcelJsRow[];
    readonly columns: ExcelJsColumn[];
    views: Array<Record<string, unknown>>;
    /** Merged ranges as `A1:B2` strings. */
    readonly model: { merges?: string[] };
    unMergeCells(...args: unknown[]): void;
    /** A range string, or a `{from, to}` object. */
    autoFilter?: unknown;
    conditionalFormattings: Array<{
      ref: string;
      rules: Array<Record<string, unknown> & { formulae?: unknown[] }>;
    }>;
    /** Per-cell rules keyed by address; mutable in place. */
    readonly dataValidations: {
      model: Record<string, Record<string, unknown> & { formulae?: unknown[] }>;
    };
    readonly tables: Record<string, unknown>;
    addTable(table: Record<string, unknown>): unknown;
    addConditionalFormatting(format: Record<string, unknown>): void;
    getCell(
      address: string | { row: number; column: number } | number,
      col?: number | string
    ): ExcelJsCell;
    /** The cell at (row, column), or undefined where none was ever created. */
    findCell(row: number, column: number): ExcelJsCell | undefined;
    getRow(row: number): ExcelJsRow;
    getColumn(column: number | string): ExcelJsColumn;
    addRow(data: unknown[] | Record<string, unknown>): ExcelJsRow;
    addRows(rows: Array<unknown[] | Record<string, unknown>>, style?: unknown): ExcelJsRow[];
    mergeCells(...args: unknown[]): void;
    /** Remove `count` rows at `start` (1-based) and insert the given rows there. */
    spliceRows(start: number, count: number, ...inserts: unknown[][]): void;
    /** Remove `count` columns at `start` (1-based) and insert the given columns there. */
    spliceColumns(start: number, count: number, ...inserts: unknown[][]): void;
    addImage(imageId: number, range: string | { tl: unknown; ext: unknown }): void;
    eachRow(iteratee: (row: ExcelJsRow, rowNumber: number) => void): void;
    eachRow(
      options: { includeEmpty?: boolean },
      iteratee: (row: ExcelJsRow, rowNumber: number) => void
    ): void;
    destroy(): void;
  }

  export interface ExcelJsWorkbook {
    /** Names with their `Sheet!$A$1:$B$2` ranges; the model is assignable. */
    readonly definedNames: {
      model: Array<{ name: string; ranges: string[] }>;
      add(range: string, name: string): void;
    };
    readonly created: Date;
    readonly modified: Date;
    creator?: string;
    lastModifiedBy?: string;
    title?: string;
    subject?: string;
    company?: string;
    keywords?: string;
    category?: string;
    description?: string;
    worksheets: ExcelJsWorksheet[];
    addWorksheet(name: string, options?: Record<string, unknown>): ExcelJsWorksheet;
    removeWorksheet(id: number | string): void;
    getWorksheet(nameOrId: string | number): ExcelJsWorksheet | undefined;
    /** Register a picture; returns the id for `worksheet.addImage`. */
    addImage(image: {
      buffer?: Buffer;
      base64?: string;
      extension: "png" | "jpeg" | "gif";
    }): number;
    readonly xlsx: ExcelJsXlsxPlane;
    readonly csv: ExcelJsCsvPlane;
  }

  export interface ExcelJsXlsxPlane {
    readFile(path: string, options?: Record<string, unknown>): Promise<ExcelJsWorkbook>;
    writeFile(path: string, options?: Record<string, unknown>): Promise<void>;
    read(
      stream: NodeJS.ReadableStream,
      options?: Record<string, unknown>
    ): Promise<ExcelJsWorkbook>;
    write(stream: NodeJS.WritableStream, options?: Record<string, unknown>): Promise<void>;
    load(buffer: Buffer, options?: Record<string, unknown>): Promise<ExcelJsWorkbook>;
    writeBuffer(options?: Record<string, unknown>): Promise<Buffer>;
  }

  export interface ExcelJsCsvPlane {
    readFile(path: string, options?: Record<string, unknown>): Promise<ExcelJsWorkbook>;
    writeFile(path: string, options?: Record<string, unknown>): Promise<void>;
    read(
      stream: NodeJS.ReadableStream,
      options?: Record<string, unknown>
    ): Promise<ExcelJsWorkbook>;
    write(stream: NodeJS.WritableStream, options?: Record<string, unknown>): Promise<void>;
    writeBuffer(options?: Record<string, unknown>): Promise<Buffer>;
  }

  export class Workbook implements ExcelJsWorkbook {
    constructor();
    readonly definedNames: {
      model: Array<{ name: string; ranges: string[] }>;
      add(range: string, name: string): void;
    };
    readonly created: Date;
    readonly modified: Date;
    creator?: string;
    lastModifiedBy?: string;
    title?: string;
    subject?: string;
    company?: string;
    keywords?: string;
    category?: string;
    description?: string;
    worksheets: ExcelJsWorksheet[];
    addWorksheet(name: string, options?: Record<string, unknown>): ExcelJsWorksheet;
    removeWorksheet(id: number | string): void;
    getWorksheet(nameOrId: string | number): ExcelJsWorksheet | undefined;
    /** Register a picture; returns the id for `worksheet.addImage`. */
    addImage(image: {
      buffer?: Buffer;
      base64?: string;
      extension: "png" | "jpeg" | "gif";
    }): number;
    readonly xlsx: ExcelJsXlsxPlane;
    readonly csv: ExcelJsCsvPlane;
  }

  const ExcelJS: {
    Workbook: typeof Workbook;
  };
  export default ExcelJS;
}
