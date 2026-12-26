export type ToolCallStatus = "created" | "running" | "finished" | "cancelled";

export type ToolCallTransition =
  | { type: "created"; id: string; toolName: string; arguments: string; at: number }
  | { type: "started"; id: string; at: number }
  | { type: "finished"; id: string; result: string; error?: string; at: number }
  | { type: "cancelled"; id: string; result: string; error?: string; at: number };

export interface ToolCallRecord {
  id: string;
  toolName: string;
  arguments: string;
  status: ToolCallStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  result?: string;
  error?: string;
  /** The call spawned (or tried to spawn) the bundled Chromium; set by the runtime, never inferred by clients. */
  launchedBrowser?: true;
}
