/**
 * Create-on-existing disposition — host-upgrade vs block.
 *
 * A `workspace_create` on an existing path is the intended full rewrite in ONE
 * call, and `create()` overwrites (the previous bytes are checkpointed). It is
 * never refused for size: the payload has already been generated, and a block
 * after that only costs the model its work. The one refusal is an empty
 * payload, which would wipe the file.
 */

import { pathKindHasSymbols } from "../../../tools/workspace-write/edit-guidance.js";
import {
  resolveWriteCompletionStrategy,
  type WriteCompletionStrategy
} from "./write-completion-policy.js";
import { buildWriteCompletionRecoveryMode } from "./write-completion-recovery.js";
import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";
import type { PolicyRefusal } from "../../policy/steering-render.js";

export type CreateOnExistingDisposition = { action: "host_upgrade" } | { action: "block" };

export interface CreateOnExistingInput {
  newContentChars: number;
  /** Bootstrap stub / disposable placeholder — always upgrade. */
  isStubOrPlaceholder?: boolean;
}

export function resolveCreateOnExistingDisposition(
  input: CreateOnExistingInput
): CreateOnExistingDisposition {
  if (input.isStubOrPlaceholder) return { action: "host_upgrade" };
  return input.newContentChars <= 0 ? { action: "block" } : { action: "host_upgrade" };
}

/** Refusal of an empty create over an existing file — names the way to change the file. */
export function buildCreateTargetExistsRefusal(relativePath: string): PolicyRefusal {
  return {
    code: "workspace_create_existing",
    body:
      `\`${relativePath}\` already exists. ` +
      `workspace_create had empty content — do not retry create. ` +
      `Read the file, then workspace_replace` +
      (pathKindHasSymbols(relativePath) ? " / workspace_replace_symbol" : "") +
      `.`
  };
}

export function buildCreateOnExistingRecoveryMode(relativePath: string): RecoveryModeState {
  const strategy: WriteCompletionStrategy = resolveWriteCompletionStrategy({
    path: relativePath,
    pathExists: true,
    toolName: "workspace_create",
    reason: "create_exists"
  });
  return buildWriteCompletionRecoveryMode(strategy);
}
