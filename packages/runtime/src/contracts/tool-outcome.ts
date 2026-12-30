export interface FidelityReport {
  requested: Record<string, number>;
  delivered: Record<string, number>;
  dropped: Array<{ what: string; why: string; remedy: string }>;
  normalizations: string[];
}

/** Typed fact about how the harness handled a call; `renderModelContent` writes its one line. */
export interface OutcomeNote {
  code: string;
  fields?: Record<string, string | number>;
}

export type ToolOutcome<Out = unknown> =
  | { status: "ok"; value: Out; notes?: OutcomeNote[] }
  | { status: "ok_partial"; value: Out; fidelity: FidelityReport; notes?: OutcomeNote[] }
  | { status: "error"; error: { code: string; message: string; retryable?: boolean } };

export interface ToolOutcomePresentation {
  status: ToolOutcome["status"];
  fidelity?: FidelityReport;
  error?: { code: string; message: string; retryable?: boolean };
  notes?: OutcomeNote[];
}
