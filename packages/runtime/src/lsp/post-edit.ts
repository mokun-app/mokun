import path from "node:path";

import { findServerForExtension } from "../diagnostics/lsp-detect.js";
import { LSP_REQUEST_PRIOR_MS } from "./jsonrpc-stdio.js";
import { getLspClientForFile } from "./server-session.js";

/**
 * Language-server diagnostics for exactly `content`. `null` when no server
 * owns the file; `fresh: false` when one does but did not answer for this text
 * in time — the caller must then neither report nor compare LSP errors.
 */
export async function supplementWithLspDiagnostics(
  workspaceRoot: string,
  filePath: string,
  content: string,
  timeoutMs = LSP_REQUEST_PRIOR_MS
): Promise<{ report: string | null; fresh: boolean } | null> {
  const ext = path.extname(filePath).toLowerCase();
  if (!findServerForExtension(workspaceRoot, ext)) return null;
  try {
    const client = getLspClientForFile(workspaceRoot, filePath);
    if (!client) return null;
    const absPath = path.resolve(workspaceRoot, filePath);
    const { fresh } = await client.collectFreshDiagnostics(absPath, content, timeoutMs);
    return fresh
      ? { report: client.ledger.formatReport(absPath, workspaceRoot), fresh: true }
      : { report: null, fresh: false };
  } catch {
    return { report: null, fresh: false };
  }
}
