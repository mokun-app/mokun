import { projectOf, type ThinkingSurface } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";

/** Whose thinking level a conversation runs at: the designs' own in a design project. */
export function thinkingSurfaceOf(ctx: GuiRuntimeContext, scope: SessionScope): ThinkingSurface {
  return projectOf(ctx, scope).designProject ? "design" : "chat";
}
