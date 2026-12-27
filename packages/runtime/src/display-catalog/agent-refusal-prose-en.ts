import type { PhraseTemplate } from "./step-prose-en.js";

/** Why the runtime refuses an automation's handle or a change of its rules, in the base language. */
export const AGENT_REFUSAL_PROSE_EN = {
  "handle.error.characters":
    "Use letters, numbers, - and _ (up to {max} characters, starting with a letter or number).",
  "handle.error.length":
    "Use letters, numbers, - and _ (up to {max} characters, starting with a letter or number).",
  "handle.error.reserved": "This handle is reserved for a built-in sub-agent.",
  "handle.error.taken": "Another automation already uses this handle. Try @{name}.",
  "grant.error.not_a_connection": '"{name}" is not a connection of this app',
  "grant.error.tool_not_of": '"{tool}" is not a tool of "{server}"',
  "grant.error.tool_not_listed": '"{tool}" is not a tool listed now',
  "grant.error.folder_needs_path": "A folder needs a path",
  "grant.error.folder_is_home": "Name a folder inside the home folder",
  "grant.error.folder_not_absolute": "Use an absolute path or one starting with ~/.",
  "grant.error.folder_too_broad":
    "That folder is too broad: pick a subfolder (not the home folder, a drive or a volume itself).",
  "grant.error.folder_system_folder":
    "System folders and credential or app-state folders (~/.ssh, ~/Library, the Mokun settings) are off limits.",
  "grant.error.folder_outside_home":
    "Folders must be inside the home folder or on a mounted volume (/Volumes, /mnt, /media or another drive).",
  "grant.error.folder_hidden_folder":
    "Folders that start with a dot directly under the home folder (~/.config) are off limits.",
  "grant.error.not_a_website": '"{host}" is not a website address',
  "grant.error.local_needs_port": '"{host}" is this computer: name the port, like {host}:5173',
  "grant.error.shared_suffix": '"{host}" names every site below it: name one site',
  "grant.error.not_public_site": '"{host}" is not a public website',
  "grant.error.command_empty": "A command rule needs a command",
  "grant.error.command_not_plain":
    '"{command}" is not one plain command: allow each command on its own, without redirects or nested shells',
  "grant.error.command_not_rule": '"{command}" is not a command rule',
  "grant.error.not_a_rule": '"{rule}" is not a permission rule',
  "grant.error.too_many_rules": "An automation holds at most {max} rules",
  "grant.error.rule_too_long": "A rule is too long"
} satisfies Record<string, PhraseTemplate>;

export type AgentRefusalProseKey = keyof typeof AGENT_REFUSAL_PROSE_EN;
