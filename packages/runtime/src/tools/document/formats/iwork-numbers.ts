/**
 * Apple Numbers without the Numbers app: the bundled Python reads the file with `numbers-parser`
 * (pinned in scripts/python-packages-pin.json) and writes an .xlsx with
 * openpyxl — one worksheet per table, values as Numbers shows them — so the
 * normal Excel reader takes over and refs look like any workbook's. No
 * Automation prompt, works on every platform. Pages / Keynote stay with the
 * app export (tier 1).
 */

import { execFile } from "node:child_process";
import path from "node:path";
import { buildUserToolEnv } from "../../../platform/user-tool-env.js";
import { promisify } from "node:util";

import { hostSpawnCwd } from "../../../platform/host-spawn-cwd.js";
import { resolveBundledPython } from "../../run-analysis/run-analysis-python.js";

const execFileAsync = promisify(execFile);
/**
 * Safety cap on one conversion; a Numbers file is opened rarely, so there is nothing to learn from.
 * @provenance cap
 */
const CONVERT_TIMEOUT_MS = 120_000;

/** Reads argv[1] (.numbers), writes argv[2] (.xlsx); sheet names "Sheet · Table", ≤ 31 chars, unique. */
const CONVERT_SCRIPT = String.raw`
import sys, datetime
from numbers_parser import Document
from openpyxl import Workbook

doc = Document(sys.argv[1])
wb = Workbook()
wb.remove(wb.active)
used = set()
for sheet in doc.sheets:
    for table in sheet.tables:
        base = sheet.name if len(sheet.tables) == 1 else f"{sheet.name} · {table.name}"
        title = "".join(c for c in base if c not in '[]:*?/\\')[:31] or "Sheet"
        n = 2
        while title in used:
            suffix = f" ({n})"
            title = title[: 31 - len(suffix)] + suffix
            n += 1
        used.add(title)
        ws = wb.create_sheet(title)
        for r, row in enumerate(table.rows()):
            for c, cell in enumerate(row):
                value = cell.value
                if value is None:
                    continue
                if isinstance(value, datetime.timedelta):
                    value = cell.formatted_value
                ws.cell(row=r + 1, column=c + 1, value=value)
                if cell.formula:
                    ws.cell(row=r + 1, column=c + 1).value = value
if not wb.sheetnames:
    wb.create_sheet("Sheet")
wb.save(sys.argv[2])
`;

export function numbersParserAvailable(): boolean {
  return resolveBundledPython() !== null;
}

/** Convert a .numbers file into `<outDir>/<name>.xlsx`; throws with the reason when it cannot. */
export async function numbersToXlsx(filePath: string, outDir: string): Promise<string> {
  const python = resolveBundledPython();
  if (!python) throw new Error("the bundled Python is not installed");
  const target = path.join(outDir, `${path.basename(filePath, path.extname(filePath))}.xlsx`);
  try {
    await execFileAsync(python.pythonBin, ["-I", "-c", CONVERT_SCRIPT, filePath, target], {
      cwd: hostSpawnCwd(),
      timeout: CONVERT_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      env: buildUserToolEnv({ PYTHONDONTWRITEBYTECODE: "1" })
    });
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    const last = typeof stderr === "string" ? stderr.trim().split("\n").pop() : undefined;
    throw new Error(
      `numbers-parser could not read ${path.basename(filePath)}${last ? `: ${last}` : ""}`
    );
  }
  return target;
}
