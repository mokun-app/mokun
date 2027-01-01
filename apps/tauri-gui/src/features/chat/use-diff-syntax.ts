/**
 * Syntax colors of one hunk's lines — Swift `DiffSyntaxColors`. Each side is
 * colored as one text, so a comment or string that spans lines keeps its color
 * within the hunk; whether a line was added or removed shows in its ground.
 */

import { useEffect, useState } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { SyntaxRun } from "../editor/editor-highlight.js";
import type { DiffHunk, DiffLine } from "./tool-diff-rows.js";

export type DiffSide = "before" | "after";

/** The colored runs of a line, or undefined while it is drawn plain. */
export type DiffSyntax = (line: DiffLine, side?: DiffSide) => SyntaxRun[] | undefined;

const PLAIN: DiffSyntax = () => undefined;

/** Runs over a joined text, taken apart at its line breaks: one list per line. */
export function runsByLine(runs: readonly SyntaxRun[]): SyntaxRun[][] {
  const lines: SyntaxRun[][] = [[]];
  for (const run of runs) {
    run.text.split("\n").forEach((text, index) => {
      if (index > 0) lines.push([]);
      if (text) lines.at(-1)!.push({ ...run, text });
    });
  }
  return lines;
}

/** What `highlightSnippet` finds a language by: the extension, or a name such as `Dockerfile`. */
export function languageOfPath(path: string): string {
  const name = path.split("/").at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : name;
}

async function colorLines(
  lines: readonly DiffLine[],
  language: string,
  mode: ThemeMode
): Promise<Map<number, SyntaxRun[]>> {
  const engine = await import("../editor/editor-highlight.js");
  const source = lines.map((line) => line.text).join("\n");
  const runs = await engine.highlightSnippet(source, language, mode);
  const split = runs ? runsByLine(runs) : [];
  return split.length === lines.length
    ? new Map(lines.map((line, index) => [line.number, split[index]!]))
    : new Map();
}

/** Colors for the first `rows` rows of a hunk; plain until they arrive or for an unknown language. */
export function useDiffSyntax(
  hunk: DiffHunk,
  rows: number,
  path: string | undefined,
  mode: ThemeMode
): DiffSyntax {
  const [syntax, setSyntax] = useState<{ of: DiffHunk; text: DiffSyntax } | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const shown = hunk.rows.slice(0, rows);
    const side = (pick: DiffSide): Promise<Map<number, SyntaxRun[]>> =>
      colorLines(
        shown.flatMap((row) => row[pick] ?? []),
        languageOfPath(path),
        mode
      );
    void Promise.all([side("before"), side("after")])
      .then(([before, after]) => {
        if (!live) return;
        const text: DiffSyntax = (line, at = line.kind === "removed" ? "before" : "after") =>
          (at === "before" ? before : after).get(line.number);
        setSyntax({ of: hunk, text });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [hunk, rows, path, mode]);
  return syntax?.of === hunk ? syntax.text : PLAIN;
}
