/**
 * The scope vocabulary of the skill / connector / settings calls: "global" is
 * the app (one answer for Chat, Code and Design), "project" the project the
 * call names (`workspaceRoot`) with its own override.
 */
export type IpcSwitchScope = "global" | "project";

/** One switch as a client shows it: the value that applies, and who decides it. */
export interface IpcSwitchWire<Value> {
  value: Value;
  /** "project": the named project stores its own override; "global": it follows the app. */
  origin: IpcSwitchScope;
}

/**
 * The app-held switches for the addressed scope: `scope: "global"`
 * answers the app's own values (every origin "global").
 */
export interface IpcSwitchesWire {
  mcpEnabled: IpcSwitchWire<boolean>;
  skillsEnabled: IpcSwitchWire<boolean>;
  /** Run every command without asking; a flagged command still asks. */
  shellAutoApprove: IpcSwitchWire<boolean>;
}
