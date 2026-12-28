import type { IpcMethod } from "../protocol/method-map.js";
import { AGENTS_PARAM_SHAPES } from "./agents.js";
import { BROWSER_PANE_PARAM_SHAPES } from "./browser-pane.js";
import { CANVAS_PARAM_SHAPES } from "./canvas.js";
import { CHAT_FILES_PARAM_SHAPES } from "./chat-files.js";
import { CONTEXT_FILES_PARAM_SHAPES } from "./context-files.js";
import { DELETED_FILES_PARAM_SHAPES } from "./deleted-files.js";
import { DESIGN_PARAM_SHAPES } from "./design.js";
import { EXTENSIONS_PARAM_SHAPES } from "./extensions.js";
import { GENERATION_PARAM_SHAPES } from "./generation.js";
import { IMPORT_PARAM_SHAPES } from "./import.js";
import { INSPECTOR_PARAM_SHAPES } from "./inspector.js";
import { KEPT_WORKTREE_PARAM_SHAPES } from "./kept-worktrees.js";
import { LOCAL_MODEL_PARAM_SHAPES } from "./local-models.js";
import { RUNTIME_PARAM_SHAPES } from "./runtime.js";
import { SESSIONS_PARAM_SHAPES } from "./sessions.js";
import { SPEECH_PARAM_SHAPES } from "./speech.js";
import { STANDING_GRANT_PARAM_SHAPES } from "./standing-grants.js";
import { SETTINGS_PARAM_SHAPES } from "./settings.js";
import type { ParamShape } from "./types.js";

/** The single declaration of every IPC method's params; the router checks it before any processor runs. */
export const IPC_PARAM_SHAPES: Readonly<Record<IpcMethod, ParamShape>> = {
  ...AGENTS_PARAM_SHAPES,
  ...BROWSER_PANE_PARAM_SHAPES,
  ...CANVAS_PARAM_SHAPES,
  ...CHAT_FILES_PARAM_SHAPES,
  ...CONTEXT_FILES_PARAM_SHAPES,
  ...DELETED_FILES_PARAM_SHAPES,
  ...DESIGN_PARAM_SHAPES,
  ...EXTENSIONS_PARAM_SHAPES,
  ...GENERATION_PARAM_SHAPES,
  ...IMPORT_PARAM_SHAPES,
  ...INSPECTOR_PARAM_SHAPES,
  ...KEPT_WORKTREE_PARAM_SHAPES,
  ...LOCAL_MODEL_PARAM_SHAPES,
  ...RUNTIME_PARAM_SHAPES,
  ...SESSIONS_PARAM_SHAPES,
  ...SETTINGS_PARAM_SHAPES,
  ...SPEECH_PARAM_SHAPES,
  ...STANDING_GRANT_PARAM_SHAPES
};
