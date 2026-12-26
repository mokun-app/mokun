import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import type { ToolResultProvenance } from "../../provenance/types.js";
import type { OrchestratorHost } from "./types.js";
import type { UnrunReason } from "../../turn/tool-call/tool-result-report.js";
import type { CollectTargets } from "../../../utils/tool-call-context.js";
import type { ExecutePhaseHost } from "./phase-hosts.js";

export type RawExecutedToolResultRow = {
  id: string;
  name: string;
  content: string;
  modelContent: string;
  structuredEvidence?: { failingTests?: string[] };
  /** The harness wrote this result instead of the tool: its own refusals stay readable. */
  harnessRefusal?: true;
  /** A preview answered in the tool's place: nothing happened on disk. */
  simulated?: true;
  /** The executor answered without running the call (see `ExecutedToolResult.unrun` in tool-executor). */
  unrun?: UnrunReason;
  /** A program's own report: the tool ran. */
  programResult?: true;
  programFailed?: true;
  /** What a collection call resolved on the write plane; the browser-rendered follow-up writes exactly these. */
  collectTargets?: CollectTargets;
  /** The workspace files the call really opened (see `ExecutedToolResult.openedFiles` in tool-executor). */
  openedFiles?: string[];
};

export type ExecutedToolResultRow = RawExecutedToolResultRow & {
  provenance: ToolResultProvenance;
};

export type RecordToolResultsHost = ToolSurfaceStateHost<"activeToolSnapshot"> &
  Pick<
    OrchestratorHost,
    | "eventEmitter"
    | "gateway"
    | "gatewayForRole"
    | "history"
    | "id"
    | "maybeRefreshToolsForContext"
    | "modelProfileCache"
    | "registry"
    | "untrustedContentLedger"
    | "workspaceRoot"
  > &
  Pick<ExecutePhaseHost, "middlewares" | "resolveAttachments">;
