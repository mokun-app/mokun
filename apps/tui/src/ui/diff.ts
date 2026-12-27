/** A unified diff as coloured terminal lines. */

import { paint } from "./theme.js";
import { fit } from "./lines.js";

export function diffLines(diff: string, width: number, limit = Infinity): string[] {
  const rows = diff.replace(/\n$/, "").split("\n");
  const shown = rows.slice(0, limit).map((row) => {
    if (row.startsWith("@@")) return paint.muted(fit(row, width));
    if (row.startsWith("+++") || row.startsWith("---")) return paint.bold(fit(row, width));
    if (row.startsWith("+")) return paint.success(fit(row, width));
    if (row.startsWith("-")) return paint.danger(fit(row, width));
    return fit(row, width);
  });
  if (rows.length > shown.length) shown.push(paint.muted(`… ${rows.length - shown.length} more`));
  return shown;
}
