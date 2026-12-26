import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { recordWorkspaceRead } from "../../workspace/workspace-tools.js";
import {
  clampArtifactReadLimit,
  compactHtmlArtifactContent,
  hasActionableArtifactQualityFindings,
  htmlQualityReport
} from "../../artifact/artifact-html-quality.js";
import { artifactSummary, readArtifactManifest } from "../../artifact/artifact-manifest.js";
import {
  artifactStateKey,
  inferArtifactTypeFromContent
} from "../../artifact/artifact-page-identity.js";
import {
  libraryRoots,
  resolveArtifactPath,
  resolveArtifactPathForRead
} from "../../artifact/artifact-resolve.js";
import { readOfficeArtifactView } from "./artifact-office-read.js";
import { isOfficeQaPath, officeQaReport } from "../../office-qa.js";
import { officeSidecarCandidates } from "../../artifact/write-target.js";
import {
  tryResolveGrantedReadPath,
  type WorkspaceGrant,
  type SandboxRootSource
} from "../../sandbox-roots.js";
import { loadWhiteboardSpec } from "../../artifact/artifact-whiteboard-read.js";
import { pageMedium } from "../../artifact/page-medium.js";
import {
  outlineWhiteboard,
  whiteboardHints,
  whiteboardQualityReport
} from "../../../whiteboard/whiteboard-lint.js";
import { unknownErrorMessage, noteSuppressedError } from "../../../utils/unknown-error.js";
import { withFilmEvidence, type FilmEvidenceDeps } from "./artifact-film-handlers.js";

export async function handleListArtifacts(
  workspaceRoot: string,
  args: Record<string, unknown>,
  roots: SandboxRootSource
): Promise<string> {
  const { abs, rel } = resolveArtifactPath(workspaceRoot, args.path ?? "artifacts", roots);
  // Without a path the listing is the whole reachable catalog: this chat's
  // artifacts plus what the user promoted to the project (every chat's).
  const library = args.path === undefined ? await projectLibraryEntries(roots) : undefined;
  try {
    const entries = await readdir(abs, { withFileTypes: true });
    const visibleEntries = entries.filter((entry) => entry.name !== ".mokun");
    const items = await Promise.all(
      visibleEntries.map(async (entry) => {
        const childAbs = path.join(abs, entry.name);
        const childRel = path.join(rel, entry.name);
        return {
          kind: entry.isDirectory() ? "dir" : "file",
          ...(entry.isDirectory()
            ? { path: childRel }
            : await artifactSummary(workspaceRoot, childAbs, childRel))
        };
      })
    );
    return JSON.stringify({
      success: true,
      path: rel,
      entries: visibleEntries
        .map((entry) => `${entry.isDirectory() ? "dir " : "file"} ${path.join(rel, entry.name)}`)
        .sort(),
      items: items.sort((a, b) => a.path.localeCompare(b.path)),
      ...(library ? { projectLibrary: library } : {})
    });
  } catch (error) {
    const message = unknownErrorMessage(error);
    return JSON.stringify({ success: false, path: rel, error: message });
  }
}

/** Top-level folders of the project library, by absolute path; undefined when there is none. */
async function projectLibraryEntries(
  roots: SandboxRootSource
): Promise<{ path: string; entries: string[] } | undefined> {
  const root = libraryRoots(roots)[0];
  if (!root) return undefined;
  const entries = await readdir(root, { withFileTypes: true }).catch((error: unknown) => {
    noteSuppressedError("artifact-read-handlers.projectLibraryEntries", error, "probe");
    return [];
  });
  const dirs = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => path.join(root, entry.name))
    .sort();
  return dirs.length > 0 ? { path: root, entries: dirs } : undefined;
}

type LoadedBoard = NonNullable<Awaited<ReturnType<typeof loadWhiteboardSpec>>>;
type ReadManifest = Awaited<ReturnType<typeof readArtifactManifest>>;

/**
 * A saved board answers with its outline: it includes the user's canvas edits,
 * and its HTML is renderer output — the ids in the outline are what the model
 * edits against.
 */
function whiteboardOutlineResult(rel: string, board: LoadedBoard, manifest: ReadManifest): string {
  const hints = whiteboardHints(board.spec);
  return JSON.stringify({
    success: true,
    path: rel,
    kind: "whiteboard",
    revision: board.revision,
    content: outlineWhiteboard(board.spec, 12_000),
    contentMode: "whiteboard-outline",
    ...(hints.length > 0 ? { hints } : {}),
    versions: manifest?.versions ?? [],
    message:
      "Current board (including the user's edits). Change it with create_whiteboard_artifact ops on these ids; the renderer owns the HTML."
  });
}

/** The file's text, or for large HTML a compact summary unless `mode: "full"` asks for all of it. */
function artifactContentResult(
  args: Record<string, unknown>,
  rel: string,
  content: string,
  manifest: ReadManifest
): string {
  const mode = typeof args.mode === "string" ? args.mode : "auto";
  const maxChars = clampArtifactReadLimit(args.max_chars);
  const isLargeHtml =
    inferArtifactTypeFromContent(rel, content) === "html" && content.length > maxChars;
  const shouldSummarize = mode === "summary" || (mode !== "full" && isLargeHtml);
  const returnedContent = shouldSummarize
    ? compactHtmlArtifactContent(content, rel, manifest, maxChars)
    : content;
  return JSON.stringify({
    success: true,
    path: rel,
    content: returnedContent,
    contentMode: shouldSummarize ? "summary" : "full",
    truncated: shouldSummarize,
    totalLength: content.length,
    fullContentAvailable: shouldSummarize,
    manifest,
    quality: manifest?.quality,
    versions: manifest?.versions ?? [],
    ...(shouldSummarize
      ? {
          message:
            'Large HTML artifact returned as a compact summary to avoid prompt bloat. Use artifact action=read with mode:"full" only for exact patch spans.'
        }
      : {})
  });
}

export async function handleReadArtifact(
  workspaceRoot: string,
  args: Record<string, unknown>,
  roots: SandboxRootSource,
  readOnlyRoots: string[] = [],
  sessionKey = ""
): Promise<string> {
  const target = await resolveArtifactPathForRead(workspaceRoot, args.path, roots);
  // Office files: text + the patch inventory, in every mode — never the ZIP bytes.
  const office = await readOfficeArtifactView(
    target.abs,
    target.rel,
    clampArtifactReadLimit(args.max_chars)
  ).catch((error: unknown) => {
    noteSuppressedError("artifact-read-handlers.handleReadArtifact", error, "probe");
    return null;
  });
  if (office) {
    await recordWorkspaceRead(workspaceRoot, target.rel, readOnlyRoots, sessionKey).catch(
      (error: unknown) => {
        noteSuppressedError("artifact-read-handlers.handleReadArtifact-2", error, "probe");
      }
    );
    return JSON.stringify(office);
  }
  let content: string | null = null;
  try {
    content = await readFile(target.abs, "utf8");
  } catch {
    content = null;
  }
  if (content === null) {
    return JSON.stringify({
      success: false,
      error:
        `Artifact not found: ${target.rel}. read_artifact only reads files under artifacts/. ` +
        `If you meant a workspace file outside artifacts/ (for example the research notes at ` +
        `.mokun/research/notes.md), use workspace_read with that exact path instead.`,
      path: target.rel
    });
  }
  const manifest = await readArtifactManifest(target.abs);
  await recordWorkspaceRead(workspaceRoot, target.rel, readOnlyRoots, sessionKey).catch(
    (error: unknown) => {
      noteSuppressedError("artifact-read-handlers.handleReadArtifact-3", error, "probe");
    }
  );
  const board = await loadWhiteboardSpec(target.abs);
  if (board && args.mode !== "full") {
    return whiteboardOutlineResult(target.rel, board, manifest);
  }
  return artifactContentResult(args, target.rel, content, manifest);
}

/** Office / PDF deliverables: structural QA through the document plane. */
async function validateOfficeDeliverable(
  workspaceRoot: string,
  requested: string,
  roots: SandboxRootSource,
  grants: readonly WorkspaceGrant[]
): Promise<string> {
  const artifact = await resolveArtifactPathForRead(workspaceRoot, requested, roots);
  const abs = existsSync(artifact.abs)
    ? artifact.abs
    : tryResolveGrantedReadPath(requested, { workspaceRoot, grants }, { mustExist: true });
  if (!abs) {
    return JSON.stringify({
      success: false,
      path: requested,
      error: `File not found: ${requested}.`
    });
  }
  const report = await officeQaReport(abs, officeSidecarCandidates(workspaceRoot, abs), {
    renderCacheDir: path.join(workspaceRoot, ".mokun", "doc-vision", "office-pdf")
  });
  const needsFixes = report.findings.some((finding) => finding.severity === "error");
  return JSON.stringify({
    success: true,
    valid: !needsFixes,
    needsFixes,
    path: existsSync(artifact.abs) ? artifact.rel : requested,
    type: report.kind,
    office: report,
    message: report.findings.length
      ? `Office QA: ${report.findings.map((f) => `${f.severity}: ${f.message}`).join(" ")} Fix with the same create tool (mode "patch").`
      : "Office QA passed: the file opens and matches its spec."
  });
}

/** A board's HTML is renderer output: only its layout hints are reported. */
function whiteboardValidationResult(
  rel: string,
  type: ReturnType<typeof inferArtifactTypeFromContent>,
  board: LoadedBoard
): string {
  return JSON.stringify({
    success: true,
    valid: true,
    needsFixes: false,
    path: rel,
    type,
    quality: whiteboardQualityReport(board.spec),
    message: "Whiteboard markup is renderer-owned; layout hints (if any) are optional."
  });
}

export async function handleValidateArtifact(
  workspaceRoot: string,
  args: Record<string, unknown>,
  roots: SandboxRootSource,
  grants: readonly WorkspaceGrant[] = [],
  film: FilmEvidenceDeps = {}
): Promise<string> {
  if (typeof args.path === "string" && isOfficeQaPath(args.path.trim())) {
    return validateOfficeDeliverable(workspaceRoot, args.path.trim(), roots, grants);
  }
  const target = await resolveArtifactPathForRead(workspaceRoot, args.path, roots);
  let content: string;
  try {
    content = await readFile(target.abs, "utf8");
  } catch {
    return JSON.stringify({
      success: false,
      error:
        `Artifact not found: ${target.rel}. validate_artifact only checks files under artifacts/ ` +
        `(chat deliverables). For a project HTML/JS file use workspace_browser_verify.`,
      path: target.rel
    });
  }
  const type = inferArtifactTypeFromContent(target.rel, content);
  const manifest = await readArtifactManifest(target.abs);
  const board = await loadWhiteboardSpec(target.abs);
  if (board) {
    return whiteboardValidationResult(target.rel, type, board);
  }
  // Pages with a medium carry no app-page rubric (`artifact-save.ts`); the
  // render check after each write reports what actually breaks.
  const medium = type === "html" ? pageMedium(workspaceRoot, target.abs, content) : null;
  const page = { abs: target.abs, html: content, outputType: medium ?? undefined, workspaceRoot };
  if (medium !== null) {
    return withFilmEvidence(
      {
        success: true,
        valid: true,
        needsFixes: false,
        path: target.rel,
        type,
        message: "Design pages have no static QA: the preview shows the rendered page."
      },
      page,
      args.at_seconds,
      film
    );
  }
  const quality =
    type === "html"
      ? htmlQualityReport(
          content,
          target.rel,
          manifest?.localStorageKey ?? artifactStateKey(target.rel)
        )
      : undefined;
  const needsFixes = hasActionableArtifactQualityFindings(quality);
  return withFilmEvidence(
    {
      success: true,
      valid: !needsFixes,
      needsFixes,
      path: target.rel,
      type,
      quality,
      message:
        type === "html"
          ? "Static artifact QA complete. Use artifact action=patch for targeted fixes; avoid a full artifact action=update unless the file is fundamentally wrong."
          : "No specialized static QA is configured for this artifact type."
    },
    page,
    type === "html" ? args.at_seconds : undefined,
    film
  );
}
