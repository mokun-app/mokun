/** The chat-project tools: the project manifest, its instructions and the documents saved in it. */

import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "../../../utils/atomic-write.js";
import path from "node:path";
import {
  CHAT_PROJECT_MANIFEST,
  chatProjectLibraryRoot,
  chatProjectRootOf
} from "../../../workspace/chat-session-layout.js";
import { addProjectContextFile } from "../../../chat/project-context-files.js";
import { setFileInContext } from "../../../chat/project-documents.js";
import { clearProjectInstructionsCache } from "../../project-instructions.js";
import { CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS } from "../chat-project-limits.js";
import { safeUploadFilename } from "../../../chat/upload-files.js";
import {
  displayGrantedPath,
  resolveWorkspaceGrants,
  tryResolveGrantedReadPath
} from "../../sandbox-roots.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { CheckpointRefusedError } from "./tool-write-context.js";
import { replaceProjectDocument } from "./project-document-replace.js";
import type { ProjectKnowledgeToolDeps } from "./project-knowledge-tool-handlers.js";

type ChatProjectManifestShape = Record<string, unknown> & {
  name?: string;
  instructions?: string;
  /** The text the last update replaced — one version back, never more. */
  instructionsPrevious?: { text: string; replacedAt: number };
  documents?: Array<Record<string, unknown>>;
  readOnlyPaths?: Array<Record<string, unknown>>;
};

function readChatProjectManifest(workspaceRoot: string): ChatProjectManifestShape | null {
  try {
    const manifestPath = path.join(chatProjectRootOf(workspaceRoot), CHAT_PROJECT_MANIFEST);
    if (!existsSync(manifestPath)) return null;
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as ChatProjectManifestShape) : null;
  } catch (error) {
    noteSuppressedError("project-knowledge-tool-handlers.readChatProjectManifest", error, "probe");
    return null;
  }
}

function writeChatProjectManifest(workspaceRoot: string, manifest: ChatProjectManifestShape): void {
  const manifestPath = path.join(chatProjectRootOf(workspaceRoot), CHAT_PROJECT_MANIFEST);
  writeFileAtomic(manifestPath, JSON.stringify(manifest, null, 2));
}

/** `library/<entry>/<file>` when `abs` is a file below the project's library, else null. */
function libraryRefOf(projectRoot: string, abs: string): string | null {
  const rel = path.relative(chatProjectLibraryRoot(projectRoot), path.resolve(abs));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return `library/${rel.split(path.sep).join("/")}`;
}

/** Replace the chat project's instructions, keeping the replaced text as one previous version. */
export async function updateProjectInstructions(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  const manifest = readChatProjectManifest(workspaceRoot);
  if (!manifest) {
    return JSON.stringify({
      success: false,
      error: "This workspace is not a chat project (no project manifest)."
    });
  }
  const instructions = typeof args.instructions === "string" ? args.instructions.trim() : "";
  if (!instructions) throw new Error("update_project_instructions requires instructions");
  const over = instructions.length - CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS;
  if (over > 0) {
    return JSON.stringify({
      success: false,
      error: `The instructions are ${over} characters over the ${CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS} limit; nothing was cut and nothing was saved. Shorten the text and send it again.`
    });
  }
  if (typeof manifest.instructions === "string" && manifest.instructions.trim()) {
    manifest.instructionsPrevious = { text: manifest.instructions, replacedAt: Date.now() };
  }
  manifest.instructions = instructions;
  writeChatProjectManifest(workspaceRoot, manifest);
  clearProjectInstructionsCache();
  await deps.refreshChatWorkspaceContext?.();
  return JSON.stringify({
    success: true,
    message:
      "Project instructions updated. They are active for new requests in this project from now on."
  });
}

/** Dispatch project-knowledge / chat-project tools. Returns null when unhandled. */
/** `save_project_document`: a file joins the project as a document, or replaces one (`replaces`). */
export async function saveProjectDocument(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { workspaceRoot, readOnlyRoots = [] } = deps;
  const manifest = readChatProjectManifest(workspaceRoot);
  if (!manifest) {
    return JSON.stringify({
      success: false,
      error: "This workspace is not a chat project (no project manifest)."
    });
  }
  const rawPath = typeof args.path === "string" ? args.path.trim() : "";
  if (!rawPath) throw new Error("save_project_document requires path");
  // Only files the agent can already see are eligible: the workspace itself
  // or a granted folder (working folder, read-only context). Arbitrary
  // absolute paths would let the agent copy any file on the machine into
  // the project.
  const sourcePath = tryResolveGrantedReadPath(rawPath, {
    workspaceRoot,
    grants: resolveWorkspaceGrants({ grants: deps.grants, readOnlyRoots })
  });
  if (!sourcePath) {
    return JSON.stringify({
      success: false,
      error:
        "save_project_document only accepts files inside the project workspace or the folders granted to this chat. Ask the user to attach the file instead."
    });
  }
  if (!existsSync(sourcePath)) {
    return JSON.stringify({ success: false, error: `File not found: ${rawPath}` });
  }
  const replaces = typeof args.replaces === "string" ? args.replaces.trim() : "";
  if (replaces) return replaceSavedProjectDocument(sourcePath, replaces, deps);
  const fileName = safeUploadFilename(
    typeof args.name === "string" && args.name.trim()
      ? args.name.trim()
      : path.basename(sourcePath),
    "document"
  );
  // Project documents are project files marked In context, reaching every chat
  // through the project library grant. A file already in the library is only
  // marked; any other joins the library as a new entry.
  const projectRoot = chatProjectRootOf(workspaceRoot);
  const libraryRef = libraryRefOf(projectRoot, sourcePath);
  let saved;
  try {
    saved = libraryRef
      ? { ...setFileInContext(projectRoot, libraryRef, true, fileName), ref: libraryRef }
      : addProjectContextFile({
          projectRoot,
          sourcePath,
          filename: path.basename(sourcePath),
          name: fileName,
          userAdded: false,
          fromProject: true,
          ...(deps.writeContext ? { beforeCreate: deps.writeContext.beforeWrite } : {})
        });
  } catch (error) {
    if (error instanceof CheckpointRefusedError) {
      return JSON.stringify({ success: false, error: error.message });
    }
    throw error;
  }
  if (!saved.success) return JSON.stringify({ success: false, error: saved.error });
  await deps.refreshChatWorkspaceContext?.();
  const storedRel = displayGrantedPath(path.join(projectRoot, ...saved.ref.split("/")), {
    workspaceRoot,
    grants: deps.grants ?? []
  });
  return JSON.stringify({
    success: true,
    path: storedRel,
    writtenPaths: libraryRef ? [] : [storedRel],
    message: `Added "${fileName}" to the project's files and marked it In context: persistent project context, indexed for project knowledge search.`
  });
}

/** `save_project_document {replaces}`: one current version of a document Mokun saved. */
async function replaceSavedProjectDocument(
  sourcePath: string,
  replaces: string,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  const replaced = replaceProjectDocument({
    projectRoot: chatProjectRootOf(workspaceRoot),
    sourcePath,
    replaces,
    ...(deps.writeContext ? { writeContext: deps.writeContext } : {})
  });
  if (!replaced.success || !replaced.abs) {
    return JSON.stringify({ success: false, error: replaced.error });
  }
  deps.noteDocumentsTouched?.([replaced.abs]);
  await deps.refreshChatWorkspaceContext?.();
  const storedRel = displayGrantedPath(replaced.abs, { workspaceRoot, grants: deps.grants ?? [] });
  return JSON.stringify({
    success: true,
    path: storedRel,
    writtenPaths: [storedRel],
    message: `Replaced the content of "${replaced.name}"; it stays In context as the one current version.`
  });
}

/** List the documents saved in the project. */
export function listProjectDocuments(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): string {
  const { workspaceRoot } = deps;
  const manifest = readChatProjectManifest(workspaceRoot);
  if (!manifest) {
    return JSON.stringify({
      success: false,
      error: "This workspace is not a chat project (no project manifest)."
    });
  }
  return JSON.stringify({
    success: true,
    project: manifest.name ?? "Untitled",
    instructions: typeof manifest.instructions === "string" ? manifest.instructions : "",
    documents: (manifest.documents ?? []).map((doc: Record<string, unknown>) => ({
      name: doc.name,
      storedPath: doc.storedPath,
      ...(typeof doc.ref === "string" ? { ref: doc.ref } : {}),
      sizeBytes: doc.sizeBytes
    })),
    readOnlyPaths: (manifest.readOnlyPaths ?? []).map((entry: Record<string, unknown>) => ({
      label: entry.label,
      path: entry.path,
      enabled: entry.enabled
    }))
  });
}
