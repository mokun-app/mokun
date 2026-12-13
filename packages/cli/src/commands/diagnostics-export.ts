/**
 * `mokun diagnostics export` — one zip with the runtime log window, host facts
 * and redacted settings, for correlating latency outliers offline. Reads local
 * files only.
 */
import path from "node:path";
import { exportDiagnosticsBundle, unknownErrorMessage } from "@mokun/runtime";
import { getBuildHash } from "../gui/build-info.js";

export const DIAGNOSTICS_EXPORT_USAGE =
  "Usage: mokun diagnostics export [--out <dir>] [--since-hours <n>]";

export interface DiagnosticsExportArgs {
  outDir: string;
  /** `undefined` leaves the runtime default window. */
  sinceHours: number | undefined;
}

/** `[--out <dir>|--out=<dir>] [--since-hours <n>|--since-hours=<n>]`; `null` on an unusable flag. */
export function parseDiagnosticsExportArgs(
  args: string[],
  cwd = process.cwd()
): DiagnosticsExportArgs | null {
  let outDir = cwd;
  let sinceHours: number | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    const inline = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : undefined;
    const flag = inline === undefined ? arg : arg.slice(0, arg.indexOf("="));
    if (flag === "--out") {
      const value = inline ?? args[++i];
      if (!value) return null;
      outDir = path.resolve(cwd, value);
    } else if (flag === "--since-hours") {
      const value = Number(inline ?? args[++i]);
      if (!Number.isFinite(value) || value <= 0) return null;
      sinceHours = value;
    } else {
      return null;
    }
  }
  return { outDir, sinceHours };
}

export async function runDiagnosticsExportCommand(args: string[]): Promise<number> {
  const parsed = parseDiagnosticsExportArgs(args);
  if (!parsed) {
    console.error(DIAGNOSTICS_EXPORT_USAGE);
    return 2;
  }
  try {
    const zipPath = await exportDiagnosticsBundle({
      outDir: parsed.outDir,
      ...(parsed.sinceHours !== undefined ? { sinceHours: parsed.sinceHours } : {}),
      buildHash: getBuildHash()
    });
    console.log(zipPath);
    return 0;
  } catch (error) {
    console.error(`diagnostics export failed: ${unknownErrorMessage(error)}`);
    return 1;
  }
}
