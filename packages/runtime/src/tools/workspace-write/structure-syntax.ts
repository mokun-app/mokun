/** TypeScript / JavaScript parse diagnostics through the compiler's parser, loaded on demand. */

import * as path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";

let typescriptLoader: Promise<typeof import("typescript") | null> | undefined;

async function loadTypeScript(): Promise<typeof import("typescript") | null> {
  typescriptLoader ??= import("typescript").catch((error: unknown) => {
    noteSuppressedError("structure-syntax.loadTypeScript", error, "probe");
    return null;
  });
  return typescriptLoader;
}

export async function syntaxDiagnostics(relativePath: string, content: string): Promise<string[]> {
  const ts = await loadTypeScript();
  if (!ts) return [];
  const sourceFile = ts.createSourceFile(
    relativePath,
    content,
    ts.ScriptTarget.Latest,
    false,
    scriptKindForPath(ts, relativePath)
  );
  const diagnostics =
    (
      sourceFile as typeof sourceFile & {
        parseDiagnostics?: readonly import("typescript").Diagnostic[];
      }
    ).parseDiagnostics ?? [];
  return diagnostics.map((diagnostic) => {
    const position =
      typeof diagnostic.start === "number"
        ? sourceFile.getLineAndCharacterOfPosition(diagnostic.start)
        : undefined;
    const location = position
      ? `line ${position.line + 1}, column ${position.character + 1}`
      : "file";
    return `${location}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`;
  });
}

function scriptKindForPath(ts: typeof import("typescript"), relativePath: string) {
  const ext = path.extname(relativePath).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}
