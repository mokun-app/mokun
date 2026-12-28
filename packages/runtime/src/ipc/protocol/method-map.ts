import type { IpcSessionMethods } from "./sessions.js";
import type { IpcBrowserPaneMethods } from "./browser-pane.js";
import type { IpcDesignMethods } from "./design.js";
import type { IpcExtensionMethods } from "./extensions.js";
import type { IpcSettingsMethods } from "./settings.js";
import type { IpcStandingGrantMethods } from "./standing-grants.js";
import type { IpcInspectorMethods } from "./inspector.js";
import type { IpcGenerationMethods } from "./generation.js";
import type { IpcCanvasMethods } from "./canvas.js";
import type { IpcChatFileMethods } from "./chat-files.js";
import type { IpcContextFileMethods } from "./context-files.js";
import type { IpcDeletedFileMethods } from "./deleted-files.js";
import type { IpcKeptWorktreeMethods } from "./kept-worktrees.js";
import type { IpcAgentMethods } from "../../agent/agent-runs/agents-ipc-wire.js";
import type { IpcSpeechMethods } from "./speech.js";
import type { IpcImportMethods } from "./import.js";
import type { IpcLocalModelMethods } from "./local-models.js";
import type { IpcRuntimeMethods } from "./runtime.js";

export interface IpcMethodMap
  extends
    IpcSessionMethods,
    IpcDesignMethods,
    IpcExtensionMethods,
    IpcSettingsMethods,
    IpcStandingGrantMethods,
    IpcInspectorMethods,
    IpcBrowserPaneMethods,
    IpcGenerationMethods,
    IpcCanvasMethods,
    IpcChatFileMethods,
    IpcContextFileMethods,
    IpcDeletedFileMethods,
    IpcKeptWorktreeMethods,
    IpcAgentMethods,
    IpcSpeechMethods,
    IpcImportMethods,
    IpcLocalModelMethods,
    IpcRuntimeMethods {}

export type IpcMethod = keyof IpcMethodMap;

export type IpcActionResult = { handled: true; result: unknown } | { handled: false };
