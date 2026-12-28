/**
 * How a server is obtained. `npm` servers are installed into Mokun's own
 * managed directory — never globally, so we neither depend on the GUI process
 * inheriting a login-shell PATH nor touch the user's global package tree.
 * `manual` servers ship with their language's toolchain manager (rustup, go,
 * pip); driving those from inside the app would fight the user's setup, so we
 * detect and instruct instead.
 */
export interface ServerInstallSpec {
  method: "npm" | "manual";
  /** npm only — installed together into the managed prefix. */
  packages?: string[];
  /** manual only — the exact command to show the user. */
  manualCommand?: string;
  docsUrl?: string;
}

export interface ServerConfig {
  command: string;
  args?: string[];
  fileTypes: string[];
  /**
   * Any of these in the workspace root offers the server; `*.sln` matches a
   * root entry by its ending. Where a server needs build settings to judge a
   * file, the marker is those settings, not the language: without them it
   * reports errors the project does not have.
   */
  rootMarkers: string[];
  initOptions?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  /** The server reports problems only when asked (`textDocument/diagnostic`), never on its own. */
  pullsDiagnostics?: boolean;
  disabled?: boolean;
  /** Biome/ruff-style servers: diagnostics only, no type intelligence. */
  isLinter?: boolean;
  /** Human-facing name for the settings UI. */
  label?: string;
  install?: ServerInstallSpec;
}

export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";

export interface Diagnostic {
  filePath: string;
  line: number;
  column: number;
  message: string;
  severity: DiagnosticSeverity;
  source?: string;
}

export interface DetectedServer {
  id: string;
  config: ServerConfig;
  commandPath: string;
  workspaceRoot: string;
}

export interface LspLocation {
  filePath: string;
  line: number;
  column: number;
}

export interface LspTextEdit {
  filePath: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  newText: string;
}

/**
 * What a `textDocument/rename` came to. `refused` covers everything that is not
 * a complete set of text edits — a server error, an empty answer, a result that
 * also creates, renames or deletes files — and carries the reason for the model.
 */
export type LspRenameResult =
  { status: "edits"; edits: LspTextEdit[] } | { status: "refused"; message: string };
