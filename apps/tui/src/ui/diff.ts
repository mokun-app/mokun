/** A unified diff as coloured terminal lines. */

import { paint } from "./theme.js";
import { fit, wrap } from "./lines.js";

/** Whether the two file lines of a block start here; a removed line may look like the first one. */
function opensFile(rows: readonly string[], at: number): boolean {
  return (
    rows[at]!.startsWith("--- ") &&
    rows[at + 1]?.startsWith("+++ ") === true &&
    rows[at + 2]?.startsWith("@@") === true
  );
}

/** The file with its counts, in place of the two lines a patch names it with. */
function fileLine(rows: readonly string[], at: number, width: number): string {
  const [before, after] = [rows[at]!.slice(4), rows[at + 1]!.slice(4)];
  const name = (after === "/dev/null" ? before : after).replace(/^[ab]\//, "");
  let [added, removed] = [0, 0];
  for (let row = at + 2; row < rows.length && !opensFile(rows, row); row += 1) {
    if (rows[row]!.startsWith("+")) added += 1;
    if (rows[row]!.startsWith("-")) removed += 1;
  }
  const counts = [
    added ? paint.success(`+${added}`) : "",
    removed ? paint.danger(`−${removed}`) : ""
  ];
  return fit([paint.bold(name), ...counts.filter(Boolean)].join(" "), width);
}

function changeLines(row: string, width: number): string[] {
  if (row.startsWith("@@") || row.startsWith("…[")) return [paint.muted(fit(row, width))];
  if (row.startsWith("+")) return wrap(row, width).map(paint.success);
  if (row.startsWith("-")) return wrap(row, width).map(paint.danger);
  return wrap(row, width);
}

/** Long lines wrap: they are what gets approved. `limit` counts the lines of the diff. */
export function diffLines(diff: string, width: number, limit = Infinity): string[] {
  const rows = diff.replace(/\n$/, "").split("\n");
  const shown: string[] = [];
  for (let at = 0; at < Math.min(rows.length, limit); at += 1) {
    if (opensFile(rows, at)) {
      shown.push(fileLine(rows, at, width));
      at += 1;
    } else shown.push(...changeLines(rows[at]!, width));
  }
  if (rows.length > limit) shown.push(paint.muted(`… ${rows.length - limit} more`));
  return shown;
}
