/** What runs without asking because the user once said "always", as the settings pages list it. */

export type StandingGrantKind =
  /** Commands that start with `value`. */
  | "command"
  /** Everything inside the folder `value`. */
  | "folder"
  /** A host the sandbox may reach. */
  | "host"
  /** A credential file the sandbox may read. */
  | "credential"
  /** A connector's tool. */
  | "connectorTool"
  /** A website the browser may act on: its settings rule. */
  | "site";

/** One grant, as `revokeStandingGrants` takes it back. */
export interface StandingGrantRef {
  kind: StandingGrantKind;
  /** The command prefix, the absolute path, the host, the tool name or the settings rule. */
  value: string;
  /** Only a command: Mokun ships it allowed inside projects; taking it back keeps it away. */
  shipped?: true;
  /** Only in the app's list: it counts in the general chats alone. */
  generalChats?: true;
}

export interface StandingGrant extends StandingGrantRef {
  /** Set where `value` is no text for a person: the tool, the site, the file inside its project. */
  label?: string;
  /** A folder that may be read, or also written; a site that may be opened, or also operated. */
  access?: "read" | "write";
  /** A shipped command the user allowed outside the project folders too. */
  outsideProjects?: true;
  /** It does nothing: no command starts like this, or `coveredBy` already allows it. */
  cleanup?: "unusable" | "covered";
  coveredBy?: string;
}

export interface StandingGrants {
  /** The user's own, newest first within a kind; the shipped commands last. */
  grants: StandingGrant[];
  /** For a project: how many of the user's grants for every project apply here too. */
  everywhere?: number;
}

/** A project that decides some of the app's switches itself, and its values where they differ. */
export interface ProjectOverrides {
  name: string;
  workspaceRoot: string;
  switches: Partial<{
    mcpEnabled: boolean;
    skillsEnabled: boolean;
    shellAutoApprove: boolean;
    shellOsSandboxMode: "off" | "prefer" | "require";
    shellSandboxFullNetwork: boolean;
    shellSandboxLocalServers: boolean;
  }>;
}
