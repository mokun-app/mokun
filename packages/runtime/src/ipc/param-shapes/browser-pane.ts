import type { IpcBrowserPaneMethods } from "../protocol/browser-pane.js";
import type { ParamShapes } from "./types.js";

export const BROWSER_PANE_PARAM_SHAPES: ParamShapes<IpcBrowserPaneMethods> = {
  browserPaneNavigate: { "url?": "string", "action?": "string", "tabId?": "string" },
  browserPaneInput: { event: "any" },
  browserPaneResize: { width: "number", height: "number", "deviceScaleFactor?": "number" },
  browserPanePick: {
    action: "string",
    "x?": "number",
    "y?": "number",
    "width?": "number",
    "height?": "number",
    "list?": "string",
    "seq?": "number",
    "tabId?": "string"
  },
  browserPanePrompt: {
    id: "string",
    accept: "boolean",
    "value?": "string",
    "index?": "number",
    "files?": "array"
  },
  browserPaneCookies: {
    action: "string",
    "sourceId?": "string",
    "token?": "string",
    "sites?": "array",
    "persist?": "boolean"
  },
  browserPaneWorkflows: null,
  browserPaneRunWorkflow: { name: "string" },
  browserPaneRecord: { action: "string", "name?": "string" },
  browserPaneSaveWorkflow: { stepIds: "array", name: "string", "replace?": "boolean" },
  browserPaneStop: null,
  browserPaneFindInPage: { query: "string", direction: "string" },
  browserPaneZoom: { level: "number" },
  browserPaneSuggest: { query: "string" },
  browserPaneDevtools: { "tabId?": "string", "cursor?": "string", "limit?": "number" },
  browserPaneDrive: { action: "string" },
  browserPaneLaunchpad: null,
  browserPaneStartScript: { name: "string" },
  browserPaneRecentPages: { "limit?": "number", "add?": "any" },
  browserPaneDevOrigins: { "url?": "string" },
  browserPaneRestartTask: { taskId: "string" },
  browserPaneCompareBefore: null
};
