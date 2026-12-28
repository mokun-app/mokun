/** Shell & security of one level, connected to the runtime (`shell-security-ports.ts`). */

import type { JSX } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { SettingsRecordPort } from "../features/settings/save-settings-patch.js";
import {
  ShellSecurityPage,
  type ShellSecurityPageProps
} from "../features/settings/ShellSecurityPage.js";
import { useShellSecurityPort, type ShellRuntimeCommands } from "./shell-security-ports.js";

/** What every level's page needs from the app. */
export interface ShellSecurityEnv {
  chatStore: ChatStore;
  commands: ShellRuntimeCommands;
  sandboxRequired: boolean;
}

type ShellSecurityPaneProps = Omit<ShellSecurityPageProps, "port" | "sandboxRequired"> & {
  env: ShellSecurityEnv;
  /** The chat project the page speaks for. */
  projectId?: string | undefined;
  /** The open code project's own settings. */
  settings?: SettingsRecordPort | undefined;
};

export function ShellSecurityPane({
  env,
  projectId,
  settings,
  ...page
}: ShellSecurityPaneProps): JSX.Element {
  const port = useShellSecurityPort({
    chatStore: env.chatStore,
    commands: env.commands,
    level: page.level,
    projectId,
    settings
  });
  return <ShellSecurityPage {...page} port={port} sandboxRequired={env.sandboxRequired} />;
}

/** The page of the app or of a project, for surfaces that are assembled outside JSX. */
export const shellSecurityPane = (props: ShellSecurityPaneProps): JSX.Element => (
  <ShellSecurityPane key={props.level} {...props} />
);
