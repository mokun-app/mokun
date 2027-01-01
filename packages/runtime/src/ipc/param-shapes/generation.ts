import type { IpcGenerationMethods } from "../protocol/generation.js";
import type { ParamShapes } from "./types.js";

export const GENERATION_PARAM_SHAPES: ParamShapes<IpcGenerationMethods> = {
  sendMessage: {
    text: "string",
    "clientMessageId?": "string",
    "attachments?": "array",
    "chatMcpServers?": "array",
    "commandHint?": "any",
    "goal?": "boolean",
    "codeComments?": "array"
  },
  clearComposerQueue: { "id?": "string" },
  updateComposerQueue: { "text?": "string", "id?": "string", "editing?": "boolean" },
  steerComposerQueue: { id: "string" },
  setApprovalMode: { mode: "string" },
  rewindTo: { "runId?": "string", "onChanged?": "string" },
  previewRewind: { runId: "id" },
  undoRewind: { "onChanged?": "string" },
  revertCheckpointFile: {
    "runId?": "string",
    "path?": "string",
    "onChanged?": "string",
    "redo?": "boolean"
  },
  undoneCheckpointFiles: { runId: "id" },
  regenerateResponse: { userMessageId: "string", assistantMessageId: "string" },
  editUserMessage: {
    messageId: "string",
    text: "string",
    "attachments?": "array",
    "chatMcpServers?": "array",
    "commandHint?": "any",
    "keepOriginalAttachments?": "boolean",
    "goal?": "boolean",
    "restoreFiles?": "boolean",
    "onChanged?": "string"
  },
  refreshWorkspaceSummary: { "workspaceRoot?": "string" },
  cancel: null,
  resume: null,
  clearMessages: null,
  attach: { "path?": "string", "data?": "string", "filename?": "string" },
  detach: { id: "string" },
  resolvePermission: {
    allowed: "boolean",
    "toolCallId?": "string",
    "rememberPathPrefix?": "string",
    "rememberRule?": "string",
    "rememberMode?": "string"
  },
  resolvePlanApproval: {
    "messageId?": "string",
    decision: "string",
    "feedback?": "string",
    "leaveOut?": "array"
  },
  resolveUserInput: {
    "id?": "string",
    "answer?": "string",
    "optionId?": "string",
    "optionIds?": "array",
    "customText?": "string",
    "cancelled?": "boolean",
    "back?": "boolean",
    "then?": "string",
    "stepIndex?": "int"
  },
  chooseInlineWidgetReply: { messageId: "string", "item?": "number", "reply?": "number" }
};
