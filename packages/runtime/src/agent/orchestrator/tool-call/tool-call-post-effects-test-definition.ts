/**
 * A run that changes how the tests run is noted as soon as it writes, against
 * the checkpoint's pre-images, so the note does not depend on a later verify.
 */
import path from "node:path";

import { noteWrittenTestDefinition } from "../../../tools/project-test-definition.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

export async function noteChangedTestDefinition(ctx: PostEffectContext): Promise<void> {
  const { loopCtx, workspaceRoot, preRunTree } = ctx;
  try {
    await noteWrittenTestDefinition({
      workspaceRoot,
      writtenFiles: [...loopCtx.files.filesModifiedThisSession.keys()],
      preImage: (rel) =>
        loopCtx.files.sessionCreatedPaths.has(rel)
          ? null
          : (preRunTree?.currentRunPreImageText?.(path.resolve(workspaceRoot, rel)) ?? undefined),
      ledger: loopCtx.evidenceLedger
    });
  } catch (error) {
    console.warn("[post-effects] test definition note failed:", error);
  }
}
