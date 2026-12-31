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
  "grant.error.rule_too_long": "A rule is too long",
  "run.error.attachment_gone": "An attached file is no longer available. Attach it again.",
  "run.error.script_attachments": "A script automation takes no attachments.",
  "run.error.script_dry_run": "A script automation cannot be previewed with a dry run.",
  "run.error.wrong_runtime": "Automations run in Mokun’s chat, not in a code project.",
  "trigger.error.folder_refused": "The folder {folder} cannot be watched. {reason}",
  "trigger.error.folder_unwatchable": "Mokun cannot watch the folder {folder}: {detail}",
  "trigger.error.watch_stopped": "Mokun stopped watching the folder {folder}.",
  "trigger.error.pull_request_unreachable":
    "Mokun cannot read the pull requests on GitHub: {detail}",
  "trigger.error.pull_request_no_project": "A pull request trigger works only in a code project."
} satisfies Record<string, PhraseTemplate>;

export type AgentRefusalProseKey = keyof typeof AGENT_REFUSAL_PROSE_EN;
