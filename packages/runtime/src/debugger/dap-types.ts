/** The parts of the Debug Adapter Protocol the debugger reads. */

export interface DapCapabilities {
  supportsConfigurationDoneRequest?: boolean;
  supportsExceptionInfoRequest?: boolean;
  exceptionBreakpointFilters?: Array<{ filter: string; default?: boolean }>;
}

export interface DapBreakpointAnswer {
  verified?: boolean;
  line?: number;
  message?: string;
}

export interface DapStackFrame {
  id: number;
  name: string;
  line: number;
  source?: { path?: string; name?: string };
}

export interface DapVariable {
  name: string;
  value: string;
  type?: string;
  variablesReference?: number;
}

export interface DapStoppedEvent {
  reason?: string;
  description?: string;
  text?: string;
  threadId?: number;
}

export interface DapEvent {
  event: string;
  body: Record<string, unknown>;
}
