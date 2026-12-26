import { lstatSync } from "node:fs";
import { access, readdir, rename, stat } from "node:fs/promises";
import path from "node:path";

import { normalizeRelPath } from "../../workspace/workspace-scan-utils.js";
import { validateWriteTarget } from "../../workspace/guards.js";
import {
  appendHarnessOwnedFile,
  openHarnessOwnedDir,
  readPlainWorkspaceFile
} from "../../utils/harness-fs.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { graphemeCutIndex, segmentWords } from "../../utils/text-segmentation.js";
import { canonicalSourceKey } from "./web-search-url-normalize.js";

/** Every ledger write (notes, archives, page sources, run reports) lands under this folder. */
export const RESEARCH_DIR_REL = ".mokun/research";
export const RESEARCH_NOTES_REL = `${RESEARCH_DIR_REL}/notes.md`;
export const RESEARCH_SOURCES_REL_DIR = `${RESEARCH_DIR_REL}/sources`;

/**
 * Rotation cap for the notes ledger at the default window (~24k tokens),
 * scaled to the live window of the writing call. The model is told to re-read
 * this file before synthesizing deliverables — without a cap it grows
 * unboundedly across sessions and eventually re-creates the exact context
 * blow-up the ledger exists to prevent. Old findings move to a timestamped
 * archive next to the ledger and stay greppable/readable on demand.
 * @provenance cap
 */
export const RESEARCH_NOTES_MAX_BYTES = 96 * 1024;

const notesWriteLocks = new Map<string, Promise<void>>();

async function withNotesWriteLock(notesAbs: string, write: () => Promise<void>): Promise<void> {
  const previous = notesWriteLocks.get(notesAbs) ?? Promise.resolve();
  const current = previous.then(write, write);
  notesWriteLocks.set(notesAbs, current);
  try {
    await current;
  } finally {
    if (notesWriteLocks.get(notesAbs) === current) {
      notesWriteLocks.delete(notesAbs);
    }
  }
}

export const DEFAULT_WEB_RESEARCH_GOAL =
  "Extract key facts, claims, pros, cons, feature lists, pricing, dates, and named sources relevant to the user's research task.";

const MARKDOWN_EXTENSION = /\.md$/i;

function researchPathRefusal(requested: string): Error {
  return new Error(
    `Research notes path must be a .md file inside ${RESEARCH_DIR_REL}/: ${requested}`
  );
}

/** Is any existing component between `root` (exclusive) and `abs` (inclusive) a symlink? */
function hasSymlinkOnPath(root: string, abs: string): boolean {
  let cursor = root;
  for (const segment of path.relative(root, abs).split(path.sep)) {
    cursor = path.join(cursor, segment);
    const stats = lstatSync(cursor, { throwIfNoEntry: false });
    if (!stats) return false;
    if (stats.isSymbolicLink()) return true;
  }
  return false;
}

/**
 * Resolve a ledger path to the absolute path it writes. `web_fetch` is a
 * read-only tool, so its ledger may only touch harness-owned research files:
 * inside `.mokun/research/` of the real workspace, no symlink on the way
 * (`.mokun`, `research`, the file itself), and through the write sandbox.
 */
function confineResearchPath(
  workspaceRoot: string,
  requested: string
): { abs: string; rel: string } {
  const root = path.resolve(workspaceRoot);
  const rel = path
    .relative(root, path.resolve(root, normalizeRelPath(requested)))
    .replace(/\\/g, "/");
  if (!rel.startsWith(`${RESEARCH_DIR_REL}/`)) throw researchPathRefusal(requested);
  const abs = validateWriteTarget(root, rel);
  if (hasSymlinkOnPath(root, abs)) throw researchPathRefusal(requested);
  return { abs, rel };
}

export function resolveResearchNotesPath(
  workspaceRoot: string,
  customPath?: string
): { abs: string; rel: string } {
  const named = customPath?.trim() || RESEARCH_NOTES_REL;
  if (!MARKDOWN_EXTENSION.test(named) || named.replace(MARKDOWN_EXTENSION, "") === "") {
    throw researchPathRefusal(named);
  }
  // A bare file name has one meaning here: a note file in the research folder.
  const requested = /[\\/]/.test(named) ? named : `${RESEARCH_DIR_REL}/${named}`;
  return confineResearchPath(workspaceRoot, requested);
}

function slugFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host.replace(/[^a-zA-Z0-9.-]+/g, "-").slice(0, 48) || "source";
  } catch (error) {
    noteSuppressedError("web-research-ledger.slugFromUrl", error, "probe");
    return "source";
  }
}

/**
 * Rotate before the ledger outgrows the model's reading budget: move the full
 * file into a timestamped archive and start fresh with a pointer.
 */
async function rotateOutgrownNotes(notes: {
  workspaceRoot: string;
  notesAbs: string;
  notesRel: string;
  header: string;
  appendedLength: number;
  checkpointManager: { recordBeforeWrite(filePath: string): void } | undefined;
}): Promise<void> {
  const { workspaceRoot, notesAbs, notesRel, header, appendedLength, checkpointManager } = notes;
  try {
    const { size } = await stat(notesAbs);
    if (size + appendedLength > scaleToolBudget(RESEARCH_NOTES_MAX_BYTES)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const archiveRel = notesRel.replace(MARKDOWN_EXTENSION, `-archive-${stamp}.md`);
      const archiveAbs = confineResearchPath(workspaceRoot, archiveRel).abs;
      // Renaming onto itself and then writing the header would erase the ledger.
      if (archiveAbs === notesAbs) {
        throw new Error(`Research notes archive would replace the ledger: ${notesRel}`);
      }
      checkpointManager?.recordBeforeWrite(archiveRel);
      await rename(notesAbs, archiveAbs);
      await writeFileAtomicAsync(
        notesAbs,
        `${header}\n> Older findings rotated to \`${archiveRel}\` — read it only when the current notes lack what you need.\n`
      );
    }
  } catch (error) {
    // Rotation is best-effort; appending to an oversized ledger still works.
    noteSuppressedError("web-research-ledger.appendWebResearchNotes", error);
  }
}

export async function appendWebResearchNotes(args: {
  workspaceRoot: string;
  url: string;
  goal: string;
  excerpt: string;
  rawContent?: string;
  notesPath?: string;
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
}): Promise<{ notesRel: string; sourceRel?: string }> {
  const { abs: notesAbs, rel: notesRel } = resolveResearchNotesPath(
    args.workspaceRoot,
    args.notesPath
  );
  args.checkpointManager?.recordBeforeWrite(notesRel);

  await openHarnessOwnedDir(args.workspaceRoot, path.posix.dirname(notesRel));

  let sourceRel: string | undefined;
  const raw = args.rawContent?.trim();
  if (raw && raw.length > args.excerpt.length + 400) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    sourceRel = path.posix.join(RESEARCH_SOURCES_REL_DIR, `${stamp}-${slugFromUrl(args.url)}.md`);
    const sourceAbs = confineResearchPath(args.workspaceRoot, sourceRel).abs;
    args.checkpointManager?.recordBeforeWrite(sourceRel);
    await openHarnessOwnedDir(args.workspaceRoot, RESEARCH_SOURCES_REL_DIR);
    await writeFileAtomicAsync(sourceAbs, `# ${args.url}\n\nGoal: ${args.goal}\n\n${raw}\n`);
  }

  const block = [
    "",
    `## ${args.url}`,
    `Goal: ${args.goal}`,
    `Saved: ${new Date().toISOString()}`,
    ...(sourceRel ? [`Full page archive: ${sourceRel}`] : []),
    "",
    args.excerpt.trim(),
    "",
    "---"
  ].join("\n");

  const header = `# Research notes\n\nAccumulated web findings for this workspace. Re-read this file before synthesizing deliverables instead of refetching pages.\n`;
  await withNotesWriteLock(notesAbs, async () => {
    let notesExist = false;
    try {
      await access(notesAbs);
      notesExist = true;
    } catch {
      notesExist = false;
    }

    if (notesExist) {
      await rotateOutgrownNotes({
        workspaceRoot: args.workspaceRoot,
        notesAbs,
        notesRel,
        header,
        appendedLength: block.length,
        checkpointManager: args.checkpointManager
      });
    }

    if (!notesExist) {
      await writeFileAtomicAsync(notesAbs, `${header}${block}`);
    } else {
      await appendHarnessOwnedFile(notesAbs, block);
    }
  });

  return { notesRel, ...(sourceRel ? { sourceRel } : {}) };
}

/** Directory (next to the notes ledger) holding one report file per deep_research run. */
export const RESEARCH_RUNS_DIR_NAME = "runs";

/**
 * Longest topic part of a run report's file name. A model copies the name back from the tool
 * result to read the report, and a word cut in half invites it to finish the word into a name
 * that does not exist, so the slug keeps whole words only.
 * @provenance design
 */
const RUN_SLUG_MAX_CHARS = 32;

function slugFromTopic(topic: string): string {
  const words = segmentWords(
    topic
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
  );
  let slug = "";
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if ([...next].length > RUN_SLUG_MAX_CHARS) break;
    slug = next;
  }
  // A first word longer than the cap (an unbroken run of text) is the one cut that remains.
  if (!slug && words[0]) slug = words[0].slice(0, graphemeCutIndex(words[0], RUN_SLUG_MAX_CHARS));
  return slug || "research";
}

/**
 * Persist one deep_research run as its own file: every source's full reading
 * under its citation label. Unlike the shared notes ledger it never rotates,
 * so the pointer the tool result gives the model stays true for the session.
 */
export async function writeResearchRunReport(args: {
  workspaceRoot: string;
  topic: string;
  markdown: string;
  notesPath?: string;
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
}): Promise<string> {
  const { rel: notesRel } = resolveResearchNotesPath(args.workspaceRoot, args.notesPath);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const rel = path.posix.join(
    path.posix.dirname(notesRel),
    RESEARCH_RUNS_DIR_NAME,
    `${stamp}-${slugFromTopic(args.topic)}.md`
  );
  const { abs } = confineResearchPath(args.workspaceRoot, rel);
  args.checkpointManager?.recordBeforeWrite(rel);
  await openHarnessOwnedDir(args.workspaceRoot, path.posix.dirname(rel));
  await writeFileAtomicAsync(abs, args.markdown);
  return rel;
}

/** A page a deep_research run already read, as its run report keeps it. */
export interface ResearchRunSection {
  /** Workspace-relative report path. */
  report: string;
  /** The run's source label (`S3`). */
  label: string;
  /** What the run kept of the page: its findings section, heading excluded. */
  section: string;
}

/**
 * Largest run report read back: a run keeps at most 40 sources of tens of KB.
 * @provenance cap
 */
const RUN_REPORT_MAX_BYTES = 4 * 1024 * 1024;

const RUN_SECTION_HEADING = /^## (S\d+) · (\S+)\s*$/gm;

/**
 * The newest run report section for `url` (matched on the canonical source
 * key), or null. Sections split only at the report's own `## S<n> · <url>`
 * headings, so a page's inner headings stay in its section.
 */
export async function findResearchRunSection(
  workspaceRoot: string,
  url: string,
  notesPath?: string
): Promise<ResearchRunSection | null> {
  let runsRel: string;
  try {
    const { rel } = resolveResearchNotesPath(workspaceRoot, notesPath);
    runsRel = path.posix.join(path.posix.dirname(rel), RESEARCH_RUNS_DIR_NAME);
  } catch (error) {
    noteSuppressedError("web-research-ledger.run-section-path", error, "probe");
    return null;
  }
  const runsAbs = path.join(path.resolve(workspaceRoot), runsRel);
  let names: string[];
  try {
    names = (await readdir(runsAbs)).filter((name) => MARKDOWN_EXTENSION.test(name));
  } catch (error) {
    noteSuppressedError("web-research-ledger.run-section-list", error, "probe");
    return null;
  }
  const wanted = canonicalSourceKey(url);
  // Report names start with an ISO stamp: reverse order is newest first.
  for (const name of names.sort().reverse()) {
    const read = readPlainWorkspaceFile(
      workspaceRoot,
      path.posix.join(runsRel, name),
      RUN_REPORT_MAX_BYTES
    );
    if (!read.ok) continue;
    const text = read.text;
    const headings = [...text.matchAll(RUN_SECTION_HEADING)];
    const at = headings.findIndex((match) => canonicalSourceKey(match[2]!) === wanted);
    if (at < 0) continue;
    const heading = headings[at]!;
    const start = heading.index + heading[0].length;
    const end = headings[at + 1]?.index ?? text.length;
    return {
      report: path.posix.join(runsRel, name),
      label: heading[1]!,
      section: text.slice(start, end).trim()
    };
  }
  return null;
}
