/**
 * run_analysis programs as files (`artifacts/scripts/<name>.py`).
 *
 * A program that produced data files is kept beside them — it can be re-run
 * when the sources change, and the user can see how a table came about. A
 * long program that failed is kept as one draft in the chat's scratch folder,
 * so the next call fixes the failing line in the file and re-runs it
 * (`script`) instead of re-sending hundreds of lines with new mistakes: a call
 * that names no output is declared read-only and leaves the project alone.
 * Scripts are work files: the chat file catalog does not list them
 * (`chat/chat-files.ts`); their writes are checkpointed.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { openHarnessOwnedDir } from "../../utils/harness-fs.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { validateWriteTarget } from "../../workspace/guards.js";
import {
  checkpointSubjectPath,
  resolveGrantedReadPath,
  type GrantPathContext
} from "../sandbox-roots.js";

import { unicodeSlug } from "../../utils/text-segmentation.js";
export const ANALYSIS_SCRIPTS_DIR = "artifacts/scripts";
/** A failed program shorter than this is cheaper to resend than to fix in a file. */
const MIN_DRAFT_LINES = 10; // @provenance design
const DRAFT_NAME = "draft.py";

export interface ScriptIo {
  workspaceRoot: string;
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
  /** The scratch folder a failed program is kept in, below the workspace; absent: it is not kept. */
  draftDir?: string;
}

const FILE_ARG_KEYS = ["file", "path", "filename", "source"] as const;

/** Program text, not a path: several lines, or words/calls without a `.py` name. */
function looksLikeProgram(value: string): boolean {
  return value.includes("\n") || (!/\.py$/i.test(value.trim()) && /[\s(=]/.test(value.trim()));
}

export interface ProgramArguments {
  script: string;
  code: string;
  /** A `.py` named as the data file became the script — drop it from the data arguments. */
  fileAsScript: boolean;
  note?: string;
}

/**
 * The program arguments as the model meant them, both coercions reported:
 * program TEXT sent as `script` runs as `code`, and a `.py` named as the data
 * `file` with no program runs as the script (models send `script:"import pandas…"`
 * or `file:"tmp_calc.py"`, which would fail or load the program as data).
 */
export function readProgramArguments(args: Record<string, unknown>): ProgramArguments {
  const script = typeof args.script === "string" ? args.script.trim() : "";
  const code = typeof args.code === "string" ? args.code : "";
  if (script && !code.trim() && looksLikeProgram(script)) {
    return {
      script: "",
      code: script,
      fileAsScript: false,
      note: "`script` held program text, so it ran as `code` — `script` names a saved .py file."
    };
  }
  const file = FILE_ARG_KEYS.map((key) => args[key])
    .find((value): value is string => typeof value === "string" && Boolean(value.trim()))
    ?.trim();
  if (
    !script &&
    !code.trim() &&
    file &&
    /\.py$/i.test(file) &&
    args.inputs === undefined &&
    args.files === undefined
  ) {
    return {
      script: file,
      code: "",
      fileAsScript: true,
      note: `${file} is a program, so it ran as \`script\` — \`file\`/\`inputs\` name the data to load.`
    };
  }
  return { script, code, fileAsScript: false };
}

/** `name.py` → `artifacts/scripts/name.py`; a path elsewhere stays as given. */
function scriptRel(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, "/");
  return trimmed.includes("/") ? trimmed : `${ANALYSIS_SCRIPTS_DIR}/${trimmed}`;
}

/** Saves the program; null when the target resolves outside the workspace (a planted link). */
async function saveScript(rel: string, code: string, io: ScriptIo): Promise<string | null> {
  let abs: string;
  try {
    abs = validateWriteTarget(io.workspaceRoot, path.join(io.workspaceRoot, rel));
  } catch (error) {
    noteSuppressedError("analysis-scripts.saveScript", error, "best-effort");
    return null;
  }
  io.checkpointManager?.recordBeforeWrite(checkpointSubjectPath(abs, io.workspaceRoot));
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, code.endsWith("\n") ? code : `${code}\n`, "utf8");
  return rel;
}

/**
 * Resolve the `script` argument: with `code`, save it there first (only under
 * artifacts/scripts/ — run_analysis is not a general file writer); without,
 * read the saved program (any readable .py).
 */
export async function resolveScriptArgument(
  script: string,
  code: string,
  io: ScriptIo,
  ctx: GrantPathContext
): Promise<{ code: string; script: string; saved: boolean } | { error: string }> {
  const rel = scriptRel(script);
  if (!rel.toLowerCase().endsWith(".py"))
    return { error: `run_analysis: script must be a .py file (got ${script}).` };
  if (code.trim()) {
    const normalized = path.posix.normalize(rel);
    if (!normalized.startsWith(`${ANALYSIS_SCRIPTS_DIR}/`) || normalized.includes("..")) {
      return {
        error: `run_analysis: scripts are saved under ${ANALYSIS_SCRIPTS_DIR}/ — pass script: "${ANALYSIS_SCRIPTS_DIR}/<name>.py".`
      };
    }
    const saved = await saveScript(normalized, code, io);
    if (!saved) return { error: `run_analysis: ${normalized} resolves outside the workspace.` };
    return { code, script: saved, saved: true };
  }
  let abs: string;
  try {
    abs = resolveGrantedReadPath(rel, ctx);
  } catch {
    return {
      error: `run_analysis: script ${rel} is outside the workspace and the granted folders.`
    };
  }
  if (!existsSync(abs))
    return {
      error: `run_analysis: script ${rel} not found — pass code with script to save it first.`
    };
  return { code: await readFile(abs, "utf8"), script: rel, saved: false };
}

async function saveDraft(code: string, io: ScriptIo): Promise<string | null> {
  if (!io.draftDir) return null;
  try {
    const dir = await openHarnessOwnedDir(io.workspaceRoot, io.draftDir);
    await writeFileAtomicAsync(
      path.join(dir, DRAFT_NAME),
      code.endsWith("\n") ? code : `${code}\n`
    );
  } catch (error) {
    noteSuppressedError("analysis-scripts.saveDraft", error, "best-effort");
    return null;
  }
  return `${io.draftDir}/${DRAFT_NAME}`;
}

function slug(fileName: string): string {
  return unicodeSlug(path.basename(fileName, path.extname(fileName)), "analysis", 48);
}

/**
 * Keep a program that was passed inline: beside the data it wrote, or as the
 * draft when a long one failed. Returns the saved path, or null.
 */
export async function keepInlineProgram(
  code: string,
  outcome: { success: boolean; dataFiles: readonly string[] },
  io: ScriptIo
): Promise<string | null> {
  if (!code.trim()) return null;
  if (outcome.success && outcome.dataFiles.length > 0) {
    return saveScript(`${ANALYSIS_SCRIPTS_DIR}/${slug(outcome.dataFiles[0]!)}.py`, code, io);
  }
  if (!outcome.success && code.split("\n").length >= MIN_DRAFT_LINES) {
    return saveDraft(code, io);
  }
  return null;
}
