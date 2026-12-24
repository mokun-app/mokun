/**
 * `mokun/folder` — the chat working folder as a chat source, told right after
 * the chat's own folder (`chat-folder.ts`), which it takes precedence over.
 * Attaching a folder appends one
 * manifest notice (counts by kind, top level, newest/largest, index coverage)
 * plus the folder-work ladder and citation contract; later changes append a
 * short delta; detaching appends a detach notice. Nothing here ever enters
 * the system prompt, so attaching mid-session costs no re-prefill.
 *
 * The ladder names only tools the current surface offers (the phone
 * companion has no listing/search tools) — rungs are gated on `tools`.
 */

import { formatBytes, type FolderManifest } from "../../folder-manifest.js";
import { UNAVAILABLE } from "../types.js";
import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";

export const MOKUN_FOLDER_KEY = "mokun/folder";

export interface FolderCoverage {
  searchable: number;
  total: number;
  ready: boolean;
}

export interface FolderSourceAttached {
  attached: true;
  root: string;
  manifest: FolderManifest;
  coverage: FolderCoverage | null;
  /** Offered tool names the ladder may name (sorted). */
  tools: string[];
}

export type FolderSourceValue = FolderSourceAttached | { attached: false };

/** Ladder-relevant tools; the ambient input filters the offered set to these. */
export const FOLDER_LADDER_TOOLS = [
  "workspace_ls",
  "search_project_knowledge",
  "workspace_search",
  "workspace_read",
  "run_analysis",
  "create_document",
  "create_spreadsheet",
  "create_presentation",
  "edit_document",
  "spawn_subagent"
] as const;

function coverageLine(coverage: FolderCoverage | null): string {
  if (!coverage || coverage.total === 0) return "";
  return coverage.ready
    ? `Search index: all ${coverage.total.toLocaleString("en-US")} files searchable.`
    : `Search index: ${coverage.searchable.toLocaleString("en-US")} of ${coverage.total.toLocaleString("en-US")} files searchable so far (indexing continues; files you open or search by path are indexed first).`;
}

function kindsLine(manifest: FolderManifest): string {
  const kinds = Object.entries(manifest.byKind)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([kind, count]) => `${count} ${kind}`)
    .join(", ");
  return `${manifest.totalFiles.toLocaleString("en-US")}${manifest.truncated ? "+" : ""} files · ${formatBytes(manifest.totalBytes)}${kinds ? `: ${kinds}` : ""}`;
}

function topLevelLine(manifest: FolderManifest): string {
  const entries = manifest.topLevel.map((entry) =>
    entry.kind === "folder" ? `${entry.name}/ (${entry.files ?? 0} files)` : entry.name
  );
  if (entries.length === 0) return "";
  return `Top level: ${entries.join(" · ")}${manifest.topLevelMore ? ` · … (+${manifest.topLevelMore} more)` : ""}`;
}

export function folderLadder(tools: readonly string[]): string[] {
  const has = (name: string) => tools.includes(name);
  const rungs: string[] = [];
  const add = (text: string) => rungs.push(`${rungs.length + 1}. ${text}`);
  if (has("workspace_ls"))
    add(
      "Orient: this manifest, then `workspace_ls` with details/sort (size, date, kind) for any folder."
    );
  const find: string[] = [];
  if (has("search_project_knowledge"))
    find.push(
      '`search_project_knowledge` for topics and other languages (level="files" picks the files, then search passages with path)'
    );
  if (has("workspace_search"))
    find.push(
      "`workspace_search` for exact words, names and numbers — it searches inside PDF/Word/Excel/PowerPoint too"
    );
  if (find.length) add(`Find: ${find.join("; ")}.`);
  if (has("workspace_read"))
    add(
      "Read by ref: copy the ref from a hit (file#Sheet!A1:F9, file#p=4, file#slide=7) into `workspace_read`; long reads end with the ref to continue."
    );
  if (has("spawn_subagent"))
    add(
      "Many files (dozens or more): split them into groups and give each group to an explore agent with `spawn_subagent` (several calls in one response); ask each for its findings with refs, then combine and check."
    );
  if (has("run_analysis"))
    add(
      "Compute with `run_analysis` — pass several refs as `inputs` to compare or join files in one run, and cite rows with `row_refs`; do not add up numbers by hand."
    );
  add(
    "Answer with evidence: give each fact from a folder file with its ref (e.g. Licenses.xlsx · Costs!C5, Report.pdf · p. 4) and end with the files you used."
  );
  if (has("edit_document"))
    add(
      "Change an existing Word/Excel/PowerPoint file or PDF with `edit_document` (text, placeholders, footnotes, cells, rows, slides; PDF pages, merge/split, forms, redaction) — everything else in the file stays as it was."
    );
  const creators = ["create_document", "create_spreadsheet", "create_presentation"].filter(has);
  if (creators.length)
    add(
      `Deliver into the folder: ${creators.map((t) => `\`${t}\``).join(" / ")} write there by default and never overwrite a file Mokun did not create.`
    );
  return rungs;
}

function renderAttached(value: FolderSourceAttached): string {
  const { manifest } = value;
  const lines = [
    `[WORKING FOLDER] ${value.root} is attached to this chat (read/write). Relative paths resolve inside it.`,
    kindsLine(manifest),
    topLevelLine(manifest),
    manifest.newest.length
      ? `Newest: ${manifest.newest.map((f) => `${f.path} (${f.modified})`).join(" · ")}`
      : "",
    manifest.largest.length
      ? `Largest: ${manifest.largest.map((f) => `${f.path} (${formatBytes(f.bytes)})`).join(" · ")}`
      : "",
    coverageLine(value.coverage),
    "Work in it:",
    ...folderLadder(value.tools)
  ];
  return lines.filter(Boolean).join("\n");
}

function renderDelta(previous: FolderSourceAttached, current: FolderSourceAttached): string {
  const parts: string[] = [];
  const delta = current.manifest.totalFiles - previous.manifest.totalFiles;
  if (delta !== 0 || previous.manifest.totalBytes !== current.manifest.totalBytes) {
    parts.push(
      `now ${kindsLine(current.manifest)}${delta ? ` (${delta > 0 ? "+" : ""}${delta} files)` : ""}`
    );
  }
  const before = new Set(previous.manifest.topLevel.map((e) => e.name));
  const added = current.manifest.topLevel.filter((e) => !before.has(e.name)).map((e) => e.name);
  if (added.length) parts.push(`new at top level: ${added.slice(0, 8).join(", ")}`);
  const coverage = coverageLine(current.coverage);
  if (coverage && coverage !== coverageLine(previous.coverage)) parts.push(coverage);
  if (JSON.stringify(previous.tools) !== JSON.stringify(current.tools)) {
    parts.push(`Work in it:\n${folderLadder(current.tools).join("\n")}`);
  }
  return parts.length ? `[WORKING FOLDER] update for ${current.root}: ${parts.join("; ")}` : "";
}

/** Equality buckets: index coverage only re-announces at 25 % steps and when ready. */
function coverageBucket(coverage: FolderCoverage | null): string {
  if (!coverage || coverage.total === 0) return "none";
  if (coverage.ready) return "ready";
  return `pct${Math.floor((coverage.searchable / coverage.total) * 4)}`;
}

function digest(value: FolderSourceValue): string {
  if (!value.attached) return "detached";
  const m = value.manifest;
  return JSON.stringify([
    value.root,
    m.totalFiles,
    m.byKind,
    m.topLevel.map((e) => e.name),
    coverageBucket(value.coverage),
    value.tools
  ]);
}

export function createFolderContextSource(store: AmbientInputStore) {
  return defineContextSource<FolderSourceValue>({
    key: MOKUN_FOLDER_KEY,
    placement: "chat",
    serialize: (value) => value,
    deserialize: (json) => json as FolderSourceValue,
    equal: (a, b) => digest(a) === digest(b),
    load: () => store.get().folder ?? UNAVAILABLE,
    renderBaseline: (value) => (value.attached ? renderAttached(value) : ""),
    renderUpdate: (previous, current) => {
      if (!current.attached) {
        return previous.attached
          ? `[WORKING FOLDER] ${previous.root} was detached from this chat. Relative paths resolve in the chat workspace again; do not use files from that folder unless the user attaches it again.`
          : "";
      }
      if (!previous.attached || previous.root !== current.root) return renderAttached(current);
      return renderDelta(previous, current);
    }
  });
}
