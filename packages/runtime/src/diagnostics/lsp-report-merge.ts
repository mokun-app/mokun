/** How a language-server report joins the syntax report and what it counts. */

export function mergeDiagnosticReports(
  syntaxReport: string | null,
  lspReport: string | null
): string | null {
  const syntax = syntaxReport?.trim() || "";
  const lsp = lspReport?.trim() || "";
  if (!syntax && !lsp) return null;
  if (!syntax) return lsp;
  if (!lsp) return syntax;
  return `${syntax}\n${lsp}`;
}

/** LSP ledger lines start with their severity (`error …`, `warning …`, `hint …`). */
export function countLspSeverities(lspReport: string | null): { errors: number; other: number } {
  let errors = 0;
  let other = 0;
  for (const line of (lspReport ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^error\b/i.test(trimmed)) errors++;
    else other++;
  }
  return { errors, other };
}
