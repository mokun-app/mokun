/**
 * `GET /api/diagnostics/export` — builds the diagnostics bundle (see
 * `support/diagnostics-export.ts`: allowlisted technical facts only) and
 * answers the zip. The client picks where it is saved, so the renderer never
 * names a path the runtime writes to. Paired phones do not get it.
 */

import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import type { ServerResponse } from "node:http";

import { makeHostStagingDir } from "../platform/host-staging.js";
import {
  exportDiagnosticsBundle,
  type DiagnosticsEnvironment
} from "../support/diagnostics-export.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

export const DIAGNOSTICS_EXPORT_PATH = "/api/diagnostics/export";

function answerError(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: message }));
}

export async function serveDiagnosticsExport(
  deps: Pick<IpcServerDeps, "buildHash">,
  fromPairedDevice: boolean,
  res: ServerResponse,
  environment: DiagnosticsEnvironment & { logDir?: string } = {}
): Promise<void> {
  if (fromPairedDevice) return answerError(res, 403, "Not available on this device");
  const outDir = await makeHostStagingDir("mokun-diagnostics-out-");
  try {
    const zipPath = await exportDiagnosticsBundle({
      ...environment,
      outDir,
      ...(deps.buildHash ? { buildHash: deps.buildHash } : {})
    });
    const bytes = await readFile(zipPath);
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": bytes.length,
      "Content-Disposition": `attachment; filename="${path.basename(zipPath)}"`,
      "Cache-Control": "no-store"
    });
    res.end(bytes);
  } catch (error) {
    answerError(res, 500, unknownErrorMessage(error));
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}
