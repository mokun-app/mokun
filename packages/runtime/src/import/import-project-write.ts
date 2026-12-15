/**
 * Imported projects become chat projects through the same deps the IPC
 * handlers use: create (manifest + folders), instructions through the update,
 * files through the attach path (staged in a scratch folder when the export
 * carried their text).
 */
import fs from "node:fs";
import path from "node:path";

import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ImportedProject, ImportedProjectFile } from "./import-bundle.js";

export type ProjectDeps = Pick<
  IpcServerDeps,
  "createChatProject" | "updateChatProject" | "attachChatProjectDocument"
>;

export interface CreatedProject {
  id: string;
  workspaceRoot: string;
  filesAttached: number;
}

/** A file name that cannot leave the scratch folder. */
function plainFileName(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
  return base.replace(/[\u0000-\u001F]/g, "").trim() || "file.txt";
}

function attachFile(
  deps: ProjectDeps,
  projectId: string,
  file: ImportedProjectFile,
  scratch: string
): boolean {
  const filename = plainFileName(file.name);
  let source = file.path;
  if (!source && file.text !== undefined) {
    source = path.join(scratch, filename);
    fs.writeFileSync(source, file.text, "utf8");
  }
  if (!source) return false;
  const result = deps.attachChatProjectDocument?.({ id: projectId, path: source, filename });
  return result?.success === true;
}

/** `stagingRoot`: a folder of Mokun's own where files that came as text are written for the attach. */
export function createImportedProject(
  deps: ProjectDeps,
  input: Pick<ImportedProject, "name" | "summary" | "instructions" | "files">,
  stagingRoot: string
): CreatedProject {
  if (!deps.createChatProject) throw new Error("Projects are not available in this runtime");
  const project = deps.createChatProject({
    name: input.name,
    ...(input.summary ? { summary: input.summary } : {})
  });
  if (input.instructions) {
    deps.updateChatProject?.({ id: project.id, instructions: input.instructions });
  }
  let filesAttached = 0;
  fs.mkdirSync(stagingRoot, { recursive: true });
  const scratch = fs.mkdtempSync(path.join(stagingRoot, "stage-"));
  try {
    for (const file of input.files) {
      try {
        if (attachFile(deps, project.id, file, scratch)) filesAttached++;
      } catch (error) {
        noteSuppressedError("import-project-write.attachFile", error, "best-effort");
      }
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return { id: project.id, workspaceRoot: project.workspaceRoot, filesAttached };
}
