/** Syntax-level TypeScript diagnostics of one file, with Mokun's bundled compiler. */

import { createRequire } from "node:module";

import { noteSuppressedError } from "../utils/unknown-error.js";

const require_ = createRequire(import.meta.url);

interface TsModuleLike {
  transpileModule(
    input: string,
    options: {
      compilerOptions: Record<string, unknown>;
      reportDiagnostics: boolean;
      fileName?: string;
    }
  ): { diagnostics?: Array<{ messageText: unknown; start?: number }> };
  flattenDiagnosticMessageText(messageText: unknown, newLine: string): string;
}

let tsModule: TsModuleLike | null | undefined;

/**
 * Mokun's own bundled TypeScript only: a workspace `node_modules` is writable
 * by sandboxed commands, so loading its code here would run it unsandboxed
 * with the host's credentials. Syntax diagnostics do not need the project's version.
 */
function loadTypeScript(): TsModuleLike | null {
  if (tsModule !== undefined) return tsModule;
  try {
    tsModule = require_("typescript") as TsModuleLike;
  } catch (error) {
    noteSuppressedError("typescript-syntax-check.loadTypeScript", error, "probe");
    tsModule = null;
  }
  return tsModule;
}

function lineOfOffset(content: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < Math.min(offset, content.length); i++) {
    if (content[i] === "\n") line++;
  }
  return line;
}

/** null: the compiler cannot be loaded. */
export function checkTypeScriptSyntax(
  ext: string,
  resolvedText: string
): { report: string | null; syntaxErrorCount: number } | null {
  const ts = loadTypeScript();
  if (!ts) return null;
  let report: string | null = null;
  let syntaxErrorCount = 0;
  // `fileName` decides the grammar: without it, any `jsx` option parses a
  // `.ts` file as TSX and `<T>(x: T) => x` / `<number>a` become false errors.
  const isTsx = ext === ".tsx";
  const output = ts.transpileModule(resolvedText, {
    reportDiagnostics: true,
    fileName: `module${ext}`,
    compilerOptions: {
      ...(isTsx ? { jsx: 1 /* Preserve */ } : {}),
      target: 99 /* ESNext */
    }
  });
  const diagnostics = output.diagnostics ?? [];
  if (diagnostics.length > 0) {
    syntaxErrorCount = diagnostics.length;
    report = diagnostics
      .slice(0, 8)
      .map((d) => {
        const line =
          typeof d.start === "number" ? `line ${lineOfOffset(resolvedText, d.start)}: ` : "";
        return `${line}${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
      })
      .join("\n");
  }
  return { report, syntaxErrorCount };
}
