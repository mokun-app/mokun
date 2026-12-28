import type {
  ProjectOverrides,
  StandingGrantRef,
  StandingGrants
} from "../../contracts/standing-grants-wire.js";

/** The "always" answers: giving one from an ask, listing them and taking them back. */
export interface IpcStandingGrantMethods {
  /**
   * `scope: "project"`: only in one project, that of the chat whose ask is
   * `toolCallId`, else `workspaceRoot`. Without a scope it is every project;
   * a phone's call is then one for the project.
   */
  addAllowedCommands: {
    params: {
      prefixes: string[];
      scope?: "global" | "project";
      toolCallId?: string;
      workspaceRoot?: string;
    };
    result: { success: boolean; reason?: string };
  };
  allowMcpTools: { params: { toolNames: string[] }; result: { success: boolean; reason?: string } };
  /** Every "always" the user gave: the project's own with `scope: "project"`, else the app's. */
  listStandingGrants: {
    params: { scope?: "global" | "project"; workspaceRoot?: string } | undefined;
    result: StandingGrants;
  };
  /** Takes grants of the same list back, in the open chats too; returns the list as it is then. */
  revokeStandingGrants: {
    params: {
      grants: StandingGrantRef[];
      scope?: "global" | "project";
      workspaceRoot?: string;
    };
    result: StandingGrants;
  };
  /** The projects that decide one of the app's switches themselves, with their values. */
  listProjectOverrides: { params: undefined; result: { projects: ProjectOverrides[] } };
}
