/**
 * An incognito chat leaves nothing behind (`sessions/incognito-sessions.ts`). A tool
 * that writes to disk is therefore one of: inside the chat's session root (purged
 * with the chat), a cache that takes the incognito flag, or a store that holds no
 * conversation content. A new writer fails here until it is classified.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
/** The tools and the folders below them that tools write through. */
const SCANNED_DIRS = [
  TOOLS_DIR,
  path.join(TOOLS_DIR, "../sandbox"),
  path.join(TOOLS_DIR, "../workspace"),
  path.join(TOOLS_DIR, "../speech"),
  path.join(TOOLS_DIR, "../agent/project-map")
];

/** "incognito-flag": takes the flag and keeps the chat's content in memory. */
const INCOGNITO_FLAG = ["web/web-search-cache.ts", "document/artifact-cache.ts"];

/** Writes land in the chat's session root / workspace, purged with the chat or the user's own deliverable. */
const SESSION_ROOT = [
  "../workspace/chat-kept.ts",
  "../workspace/chat-session-layout.ts",
  "anchored-edit.ts",
  "artifact/artifact-export-pptx.ts",
  "artifact/artifact-lineage.ts",
  "artifact/artifact-video-capture.ts",
  "artifact/artifact-video.ts",
  "browser-pane/browser-pane-baselines.ts",
  "browser-pane/browser-pane-downloads.ts",
  "browser-pane/browser-pane-workflows.ts",
  "browser-verify/verify-screenshots.ts",
  "run-analysis/analysis-scripts.ts",
  "artifact/artifact-manifest.ts",
  "definitions/handlers/artifact-pdf-export.ts",
  "artifact/artifact-save.ts",
  "artifact/artifact-whiteboard-read.ts",
  "artifact/artifact-whiteboard-save.ts",
  "definitions/handlers/document-tool-handlers.ts",
  "definitions/handlers/presentation-tool-handlers.ts",
  "shell/shell-task-launch.ts",
  "definitions/handlers/spreadsheet-tool-handlers.ts",
  "definitions/handlers/web-collect-handler.ts",
  "definitions/handlers/web-download-handler.ts",
  "definitions/handlers/web-monitor-handler.ts",
  "document/formats/email.ts",
  "document/office-pack.ts",
  "document/office-render.ts",
  "document/platform-raster.ts",
  "npm-lifecycle-baseline.ts",
  "office-edit/edit-pdf-document.ts",
  "office-edit/edit-write-check.ts",
  "office-edit/pdf-lib-engine.ts",
  "office-edit/pdf-lib-pages.ts",
  "office-sidecar.ts",
  "presentation/presentation-generator.ts",
  "presentation/presentation-ooxml-extras.ts",
  "run-analysis/run-analysis-host-channel.ts",
  "run-analysis/run-analysis-output.ts",
  "stack-bootstrap/executor-node.ts",
  "stack-bootstrap/scaffold-utils.ts",
  "tool-result-archive.ts",
  "web/web-research-ledger.ts",
  "web/web-search-page-fetch.ts",
  "workspace/workspace-user-write.ts",
  "workspace/workspace-write.ts",
  "workspace-write/replace-in-file.ts",
  "workspace-write/batch.ts",
  "workspace-write/transform-file.ts",
  "../agent/project-map/project-map-store.ts",
  "../agent/project-map/stack-marker.ts"
];

/** Writes into a per-chat folder outside the session root that chat deletion and the incognito purge remove too. */
const PURGED_WITH_CHAT = ["chat-generated-images.ts"];

/** Writes into a private temp folder that the same call removes in its `finally`: nothing outlives the call. */
const CALL_SCRATCH = [
  "browser-verify/fake-camera.ts",
  "document/quicklook-render.ts",
  "../speech/transcribe-whisper.ts"
];

/** Host settings or tool setup: no query, page or message of a chat. Durable tools are refused in incognito by `durable-effects.ts`. */
const NO_CHAT_CONTENT = [
  "browser-pane/browser-pane-ad-block.ts",
  "browser-pane/browser-pane-recent-pages.ts",
  "definitions/handlers/chat-project-document-handlers.ts",
  "definitions/handlers/project-document-replace.ts",
  "definitions/handlers/skill-file-copy-handler.ts",
  "web/web-donsetch-ghost.ts",
  "document/fixtures/cowork-corpus.ts",
  "document/fixtures/cowork-formats.ts",
  "artifact/motion-page-test-support.ts",
  "git/git-read-test-support.ts",
  "document/media-transcription.ts",
  "mcp-allowlist-policy.ts",
  "run-analysis/run-analysis-kernel-spawn.ts",
  "run-analysis/run-analysis-python-cache.ts",
  "shell/shell-allowlist-store.ts",
  "session-worktree.ts",
  "worktree-dependency-links.ts",
  "skill-synthesis.ts",
  "../sandbox/cache-paths.ts",
  "../sandbox/sandbox-temp-paths.ts",
  "../workspace/git-control-store.ts",
  "../workspace/harness-owned-exclude.ts"
];

const WRITER_CALLS = new Set([
  "writeFileAtomic",
  "writeFileAtomicAsync",
  "updateFileAtomic",
  "writeFileSync",
  "writeFile",
  "appendFile",
  "appendFileSync",
  "createWriteStream",
  "writeJsonStore",
  "openHarnessOwnedDir",
  "openHarnessOwnedDirSync",
  "mkdirSync"
]);

function productFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return productFiles(abs);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [abs] : [];
  });
}

function callsAWriter(file: string): boolean {
  const tree = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : "";
      if (WRITER_CALLS.has(name)) found = true;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe("disk writers of tools and incognito chats", () => {
  const classified = [
    ...INCOGNITO_FLAG,
    ...SESSION_ROOT,
    ...PURGED_WITH_CHAT,
    ...CALL_SCRATCH,
    ...NO_CHAT_CONTENT
  ];
  const writers = SCANNED_DIRS.flatMap(productFiles)
    .filter(callsAWriter)
    .map((file) => path.relative(TOOLS_DIR, file).split(path.sep).join("/"))
    .sort();

  it("classifies every file that writes to disk", () => {
    expect(writers.filter((file) => !classified.includes(file))).toEqual([]);
  });

  it("lists no file that stopped writing", () => {
    expect(classified.filter((file) => !writers.includes(file))).toEqual([]);
  });

  it("the cache writers take the incognito flag", () => {
    expect(readFileSync(path.join(TOOLS_DIR, "web/web-search-types.ts"), "utf8")).toContain(
      "incognito?: boolean"
    );
    expect(readFileSync(path.join(TOOLS_DIR, "document/artifact-cache.ts"), "utf8")).toContain(
      "keepDocumentsOffDisk"
    );
  });
});
