import type { IpcSwitchScope } from "../contracts/switch-wire.js";

/** A project-scoped call (MCP, skills): the trailing chat project root defaults to the focused chat's project. */
export type ProjectWorkspaceOp<Args extends unknown[], Result = void> = (
  ...args: [...Args, workspaceRoot?: string]
) => Result | Promise<Result>;
/** A project-scoped call that can also address the app: `scope: "global"` ignores the project. */
export type ScopedProjectOp<Args extends unknown[], Result = void> = (
  ...args: [...Args, workspaceRoot?: string, scope?: IpcSwitchScope]
) => Result | Promise<Result>;
/** Object params of a project-scoped call. */
export type WithProjectRoot<Params> = Params & { workspaceRoot?: string };

/** What a settings save is addressed to: the app, or one project's override of the switches. */
export type UpdateSettingsOptions = {
  replaceAllowedCommands?: boolean;
  workspaceRoot?: string;
  scope?: IpcSwitchScope;
  clearOverrides?: string[];
};
