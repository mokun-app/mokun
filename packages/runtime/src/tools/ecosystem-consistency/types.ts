export type EcosystemConsistencySeverity = "error" | "warning";

export interface EcosystemConsistencyFinding {
  severity: EcosystemConsistencySeverity;
  file: string;
  message: string;
  detail?: string;
}

export interface EcosystemConsistencyOptions {
  workspaceRoot: string;
  relPaths: string[];
}
