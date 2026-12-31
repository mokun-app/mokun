/**
 * The actions that cannot be taken back (`contracts/destructive-actions.json`;
 * `destructive-actions.test.ts` pins this table to it). A destructive alert
 * button names its action with one of the confirm ids; a reversible action
 * has no id here to pass.
 */

export const CONFIRMED_ACTION_IDS = [
  "session.delete",
  "session.worktree.discard",
  "project.delete",
  "design.folder.delete",
  "design.project.delete",
  "design.chat.delete",
  "design.system.remove",
  "agent.delete",
  "agent.edits.discard",
  "library.remove",
  "explorer.delete",
  "editor.discard",
  "changes.discard",
  "commit.undo",
  "browser.signOut",
  "mcp.server.delete",
  "memory.delete",
  "memory.clearAll",
  "knowledge.index.delete",
  "skill.delete",
  "skill.hookApproval.revoke",
  "settings.reset",
  "settings.import",
  "backup.replace",
  "message.restore",
  "provider.remove",
  "localModel.delete",
  "import.undo"
] as const;

export type ConfirmedActionId = (typeof CONFIRMED_ACTION_IDS)[number];
