import path from "node:path";
import { existsSync } from "node:fs";

import type { ProjectOverrides } from "../contracts/standing-grants-wire.js";
import { pickGlobalProjectDefaults } from "../settings/global-project-defaults.js";
import type { AppSettings } from "../settings/app-settings.js";
import { canonicalizePath } from "../utils/canonical-path.js";
import { listChatProjects } from "./chat-project-admin.js";
import { managedChatProjectRoot } from "../chat/chat-project-index.js";
import { storedProjectSettings } from "../chat/project-settings.js";

/**
 * The projects that decide an app-held switch themselves, with their values
 * where they differ from the app's: every chat project, and the code folders
 * among `codeRoots` (the folders sessions ran in).
 */
export function listProjectOverrides(input: {
  configDir: string;
  app: AppSettings;
  codeRoots: readonly string[];
  /** The chat workspace: general chats are no project. */
  generalChatsRoot?: string | undefined;
}): ProjectOverrides[] {
  const { configDir, app } = input;
  const general = input.generalChatsRoot ? canonicalizePath(input.generalChatsRoot) : undefined;
  const chats = listChatProjects(configDir).filter(
    (project) => !project.archived && !project.isSharedChatSpace
  );
  const code = new Set(
    input.codeRoots
      .filter((root) => existsSync(root) && !managedChatProjectRoot(configDir, root))
      .map(canonicalizePath)
      .filter((root) => root !== general)
  );
  const rows = [
    ...chats.map(({ name, workspaceRoot }) => ({ name, workspaceRoot, isChatMode: true })),
    ...[...code].map((root) => ({
      name: path.basename(root),
      workspaceRoot: root,
      isChatMode: false
    }))
  ];
  return rows.flatMap(({ name, workspaceRoot, isChatMode }) => {
    const host = { settings: app, configDir, isChatMode, workspaceRoot };
    const own = Object.entries(
      pickGlobalProjectDefaults(storedProjectSettings(host, workspaceRoot))
    ).filter(([key, value]) => value !== app[key as keyof AppSettings]);
    return own.length > 0 ? [{ name, workspaceRoot, switches: Object.fromEntries(own) }] : [];
  });
}
