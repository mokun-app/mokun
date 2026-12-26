import { stat } from "node:fs/promises";
import path from "node:path";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { isBootstrapStubFile } from "../../../tools/stack-bootstrap/scaffold-fingerprint.js";
import {
  buildCreateTargetExistsRefusal,
  resolveCreateOnExistingDisposition
} from "./create-on-existing-policy.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { type PolicyRefusal } from "../../policy/steering-render.js";

/**
 * The refusal for an empty `workspace_create` over an existing non-stub file,
 * or undefined when the call may run (new file, stub, or non-empty payload).
 */
export async function createOverExistingRefusal(input: {
  workspaceRoot: string;
  toolCall: ProviderToolCall;
  relativePath: string;
  /** Create payload size; parsed from the call when absent. */
  newContentChars?: number;
}): Promise<PolicyRefusal | undefined> {
  const existing = await statExistingFile(input.workspaceRoot, input.relativePath);
  if (!existing) return undefined;

  // An empty file holds nothing to wipe; otherwise only the bootstrap fingerprint is disposable.
  const isStub =
    existing.size === 0 || (await isBootstrapStubFile(input.workspaceRoot, input.relativePath));

  const newContentChars =
    typeof input.newContentChars === "number"
      ? input.newContentChars
      : parseCreateContentChars(input.toolCall.function.arguments);

  const disposition = resolveCreateOnExistingDisposition({
    newContentChars,
    isStubOrPlaceholder: isStub
  });

  // Host-upgrade: let workspace_create overwrite (create() already O_TRUNC).
  return disposition.action === "host_upgrade"
    ? undefined
    : buildCreateTargetExistsRefusal(input.relativePath);
}

function parseCreateContentChars(argumentsJson: string): number {
  try {
    const args = JSON.parse(argumentsJson) as { content?: unknown };
    return typeof args.content === "string" ? args.content.length : 0;
  } catch (error) {
    noteSuppressedError("create-on-existing-guard.parseCreateContentChars", error, "probe");
    return 0;
  }
}

async function statExistingFile(
  workspaceRoot: string,
  relativePath: string
): Promise<{ size: number } | null> {
  const root = path.resolve(workspaceRoot);
  const target = path.resolve(root, relativePath);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return null;
  try {
    const st = await stat(target);
    return st.isFile() ? { size: st.size } : null;
  } catch (error) {
    noteSuppressedError("create-on-existing-guard.statExistingFile", error, "probe");
    return null;
  }
}
