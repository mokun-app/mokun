import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";

/** An executable the wrapper resolved to; same shape as a bridged MCP tool. */
export interface AdmittedTool {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  readOnly?: boolean;
  execute: (args: string) => Promise<string>;
}

export interface CapabilityCallAdmission {
  /** The inner call — same id as the wrapper call. */
  call: ProviderToolCall;
  tool: AdmittedTool;
}

export type ResolveCapabilityCall = (call: ProviderToolCall) => CapabilityCallAdmission | undefined;
