import type { BrowserSourceLocation } from "./types.js";

export function compactStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  return stack.split(/\r?\n/).slice(0, 8).join("\n");
}

export function parseStackLocation(stack: string | undefined): BrowserSourceLocation | undefined {
  const match = stack?.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)/);
  if (!match) return undefined;
  const url = match[1];
  const lineNumber = match[2];
  const columnNumber = match[3];
  if (!url || !lineNumber || !columnNumber) return undefined;
  return {
    url,
    lineNumber: Number(lineNumber),
    columnNumber: Number(columnNumber)
  };
}

export function normalizeConsoleLocation(location: {
  url?: string;
  lineNumber?: number;
  columnNumber?: number;
}): BrowserSourceLocation | undefined {
  if (!location.url && location.lineNumber === undefined && location.columnNumber === undefined) {
    return undefined;
  }
  return {
    ...(location.url ? { url: location.url } : {}),
    ...(typeof location.lineNumber === "number" ? { lineNumber: location.lineNumber } : {}),
    ...(typeof location.columnNumber === "number" ? { columnNumber: location.columnNumber } : {})
  };
}
