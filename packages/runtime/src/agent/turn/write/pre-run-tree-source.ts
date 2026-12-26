/** See {@link AgentOrchestratorConfig.preRunTree}; the checkpoint manager implements it. */
export interface PreRunTreeSource {
  materializeCurrentRunPreImages(targetRoot: string): { restored: number; skipped: string[] };
  /** One file's text before this submit's first change to it; null: none kept (design write-scope evidence). */
  currentRunPreImageText?(filePath: string): string | null;
}
