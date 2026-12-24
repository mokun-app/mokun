import type { IpcKeptWorktreeMethods } from "../protocol/kept-worktrees.js";
import type { ParamShapes } from "./types.js";

export const KEPT_WORKTREE_PARAM_SHAPES: ParamShapes<IpcKeptWorktreeMethods> = {
  listKeptWorktrees: {},
  discardKeptWorktree: { id: "id" }
};
