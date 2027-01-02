/**
 * The runtime's own questions in the base language: run-goal
 * confirmation, MCP connect and elicitation wrappers —
 * the English source of `pendingUserInput` text the runtime authors. Part of
 * `StepProseKey` (`step-prose-en.ts`), rendered by the same `render-phrase.ts`.
 */

import type { PhraseTemplate } from "./step-prose-en.js";

export const ASK_PROSE_EN = {
  "ask.mcp_connect.question":
    "Connect {title}?\n\nThe assistant wants to use {title} ({subtitle}). Connecting adds it to your Connectors and opens your browser to sign in to {vendor}.",
  "ask.mcp_connect.approve": "Connect",
  "ask.mcp_connect.deny": "Not now",
  "ask.memory_offer.question": "Turn on memory for your general chats?",
  "ask.memory_offer.reason":
    "Mokun can then remember lasting facts and preferences across chats outside a project. You can change this in Settings.",
  "ask.memory_offer.approve": "Turn on",
  "ask.memory_offer.deny": "Not now",
  "ask.mcp.from_server": "[MCP-Server: {server}] {message}",
  "ask.mcp.needs_decision": "This MCP server needs a decision before it can continue.",
  "ask.mcp.required": "{title} (required)",
  "ask.mcp.continue": "Continue",
  "ask.mcp.decline": "Decline",
  "ask.mcp.yes": "Yes",
  "ask.mcp.no": "No",
  "ask.mcp.number": "Number",
  "ask.permission.write_outside":
    "`{tool}` wants to write outside the project folder (`{path}`). This needs your confirmation.",
  "ask.permission.read_outside":
    "`{tool}` wants to read outside the project folder ({paths}). This needs your confirmation.",
  "ask.permission.read_credential":
    "`{tool}` wants to read a credential file ({paths}). Its content would reach the model. This needs your confirmation.",
  "ask.permission.egress_signed_in":
    "`{tool}` wants to open {url} with your signed-in browser state. This needs your confirmation.",
  "ask.permission.egress_probe":
    "`{tool}` wants to contact {url} from Mokun itself, outside the sandbox. This needs your confirmation.",
  "ask.permission.refused_host":
    "{hosts} was not allowed for a command in this chat. `{tool}` wants to open it now.",
  "ask.permission.debug_outside_sandbox":
    "Start `{program}` in the debugger outside the sandbox? The program, and every expression evaluated in it, runs with your full access to this computer.",
  "ask.permission.unsandboxed_code":
    "`{tool}` wants to run code on your machine, but no operating-system sandbox is active here, so nothing contains it. This needs your confirmation.",
  "ask.permission.save_project_document":
    "`{tool}` wants to save “{name}” ({file}) as a project document. It is kept In context, so every chat of this project can find and open it, and afterwards Mokun can only read it, not change it. This needs your confirmation.",
  "ask.permission.git_control_changed":
    "`{tool}` wants to run git, but the repository's git control files changed since you last accepted them ({changes}). Hooks, filters and config commands run programs on your machine. This needs your confirmation.",
  "ask.permission.publish_git_push":
    "`{tool}` wants to push branch {branch} to {remote}. This publishes outside this computer and needs your confirmation.",
  "ask.permission.publish_git_push_commits":
    "`{tool}` wants to push branch {branch} to {remote}. Commits it sends: {commits}. This publishes outside this computer and needs your confirmation.",
  "ask.permission.publish_git_pr":
    "`{tool}` wants to open a pull request “{title}” on the hosting service. This publishes outside this computer and needs your confirmation.",
  "ask.permission.publish_mcp_write":
    "The connector does not say what this tool does: it may send, post or change something. This needs your approval.",
  "ask.permission.publish_mcp_open_world":
    "Its connector says this tool reaches beyond this computer: it can send, post or change something there. This needs your approval.",
  "ask.permission.publish_mcp_destructive":
    "Its connector says this tool can delete or overwrite data. This needs your approval.",
  "ask.permission.consent_config_write":
    "`{tool}` wants to change `{path}`, which configures commands Mokun runs with your full environment. Approving lets the file be written; its hooks stay off until you approve them on Mokun's Hooks page.",
  "ask.permission.browser_control_grant":
    "“Always” on this site also lets the agent click, type and run scripts on {host}.",
  "ask.permission.browser_chat_grant": "“Allow” covers {hosts} for the rest of this chat.",
  "ask.permission.private_network": "reach a device on your local network ({hosts}): {detail}",
  "ask.permission.leave_sandbox": "leave OS sandbox: {detail}",
  "ask.permission.shell_file_access":
    "shell file access — workspace_read / workspace_search are the usual tools: {detail}",
  "ask.permission.untrusted_destination":
    "Asked because you did not name this address and no earlier result contained it. A yes covers the site for this chat: {detail}",
  "ask.permission.untrusted_data_flow":
    "Asked because the command reuses text from web pages or tool results.",
  "ask.permission.untrusted_shell_host":
    "Asked because the command reaches {host}. You did not name it; it only appeared in web pages or tool results.",
  "ask.permission.untrusted_shell_download_run":
    "Asked because the command runs a file downloaded from web or tool results.",
  "ask.permission.untrusted_shell_install":
    "Asked because the command installs packages that web pages or tool results in this chat may have named.",
  "ask.permission.untrusted_host_grant":
    "A yes also covers later commands in this chat that reach the same host. Running downloaded files, installing packages and standing files are still asked.",
  "ask.permission.untrusted_reuse_grant":
    "A yes covers further text taken from {source} into this file in this chat.",
  "ask.permission.untrusted_shell_reuse_grant":
    "A yes also covers later commands in this chat that reuse the same content inside the sandbox, as long as they start no network tool, run no downloaded file and name no instruction or standing file.",
  "ask.permission.untrusted_upload":
    "send these files out despite untrusted content — web or tool results are in this chat and the page could be collecting them: {detail}",
  "ask.permission.untrusted_standing_instruction":
    "save — the text comes from {source} and would steer future chats: {detail}",
  "ask.permission.untrusted_write_instruction":
    "write `{path}` — the text contains commands and comes from {source}",
  "ask.permission.untrusted_write_ci":
    "write `{path}` — this file runs automatically on every push, and the text comes from {source}",
  "ask.permission.untrusted_write_hook":
    "write `{path}` — this file runs automatically on Git actions such as commit or push, and the text comes from {source}",
  "ask.permission.untrusted_write_manifest":
    "write `{path}` — scripts in this file run automatically on install, and the text comes from {source}",
  "ask.permission.untrusted_write_host":
    "write `{path}` — the text points to {host}, a site you did not name, and comes from {source}",
  "ask.permission.untrusted_write_publish": "publish — the text comes from {source}: {detail}",
  "ask.permission.project_instructions": "change this project's standing instructions: {detail}",
  "ask.permission.project_instructions_replaces":
    "change this project's standing instructions (replaces {count} characters): {detail}",
  "ask.permission.subjects_one": "{tool}: {path}",
  "ask.permission.subjects_many": "{tool} ({count}):\n{paths}",
  "ask.permission.subjects_more": "and {count} more",
  "ask.permission.subjects_recursive":
    "{detail}\nDirectories are deleted together with everything inside them.",
  "ask.permission.git_commit_series": "{count} commits, in this order:",
  "ask.permission.git_commit_paths": "commit “{message}”:\n{paths}",
  "ask.permission.git_commit_all": "commit all changes: “{message}”",
  "ask.permission.git_commit_staged": "commit the staged changes: “{message}”",
  "ask.permission.git_push_branch": "push {branch} to {remote}",
  "ask.permission.git_push_current": "push the current branch to {remote}",
  "ask.permission.git_pr_create": "open a pull request: “{title}”",
  "ask.permission.move": "move {from} to {to}",
  "ask.permission.stdin_label": "shell task {action} · {task} · {effects}",
  "ask.permission.appends_newline": "appends newline",
  "ask.permission.no_newline": "no appended newline",
  "ask.permission.closes_stdin": "{effect}, closes stdin",
  "ask.permission.stdin_input": "{label}: {input}",
  "ask.permission.stdin_no_input": "{label}: no input",
  "ask.browser.unknown_action": "Unknown browser action “{action}”",
  "ask.browser.no_action": "Browser action without an action name",
  "ask.browser.open": "Open {url}",
  "ask.browser.open_no_url": "Open a page (no URL given — the call will fail)",
  "ask.browser.open_new_tab": "Open {url} in a new tab",
  "ask.browser.new_empty_tab": "Open a new empty tab",
  "ask.browser.click": "Click {target}",
  "ask.browser.click_no_target": "Click (no usable target — the call will fail)",
  "ask.browser.click_right": "Right-click {target}",
  "ask.browser.click_middle": "Middle-click {target}",
  "ask.browser.click_double": "Double-click {target}",
  "ask.browser.click_triple": "Triple-click {target}",
  "ask.browser.click_times": "{action}, {count} times",
  "ask.browser.click_holding": "{action}, holding {keys}",
  "ask.browser.hover": "Hover over {target}",
  "ask.browser.hover_no_target": "Hover (no usable target — the call will fail)",
  "ask.browser.drag": "Drag {from} to {to}",
  "ask.browser.drag_no_target": "Drag (it needs a start and an end target — the call will fail)",
  "ask.browser.set_value": "Set {target} to “{text}”",
  "ask.browser.set_on": "Turn {target} on",
  "ask.browser.set_off": "Turn {target} off",
  "ask.browser.select_options": "Select {options} in {target}",
  "ask.browser.set_value_none": "Set a field value (no usable field or value — the call will fail)",
  "ask.browser.find": "Look for elements on the page",
  "ask.browser.viewport": "Change the page viewport: {details}",
  "ask.browser.viewport_none":
    "Change the page viewport (nothing to change given — the call will fail)",
  "ask.browser.batch": "Run {count} browser steps in order:\n{steps}",
  "ask.browser.batch_step": "{n}. {action}",
  "ask.browser.batch_none": "Run browser steps (no steps given — the call will fail)",
  "ask.browser.type_no_text": "Type (no text given — the call will fail)",
  "ask.browser.type_into": "Type “{text}” into {target}",
  "ask.browser.focused_field": "the focused field",
  "ask.browser.unusable_target": "an unusable target (the call will fail)",
  "ask.browser.replacing": "{action}, replacing its content",
  "ask.browser.then_enter": "{action}, then press Enter",
  "ask.browser.press": "Press {key}",
  "ask.browser.press_no_key": "Press a key (none given — the call will fail)",
  "ask.browser.scroll_to": "Scroll to {target}",
  "ask.browser.scroll_screen": "Scroll down one screen",
  "ask.browser.scroll_up": "Scroll up {px} px",
  "ask.browser.scroll_down": "Scroll down {px} px",
  "ask.browser.scroll_up_at": "Scroll up {px} px at {target}",
  "ask.browser.scroll_down_at": "Scroll down {px} px at {target}",
  "ask.browser.switch_tab": "Switch to tab {tab}",
  "ask.browser.close_tab": "Close tab {tab}",
  "ask.browser.switch_tab_none": "Switch to tab (none given)",
  "ask.browser.close_tab_none": "Close tab (none given)",
  "ask.browser.switch_tab_missing": "Switch to tab “{ref}” (no such tab)",
  "ask.browser.close_tab_missing": "Close tab “{ref}” (no such tab)",
  "ask.browser.tab_titled": "“{title}” ({location})",
  "ask.browser.tab_untitled": "untitled ({location})",
  "ask.browser.back": "Go back",
  "ask.browser.forward": "Go forward",
  "ask.browser.reload": "Reload the page",
  "ask.browser.close": "Close the browser",
  "ask.browser.wait_for": "Wait for “{text}”",
  "ask.browser.wait_page": "Wait for the page",
  "ask.browser.read_page": "Read the page",
  "ask.browser.record_start": "Start recording flow “{workflow}”",
  "ask.browser.record_start_no_name": "Start recording a flow (no name given — the call will fail)",
  "ask.browser.record_stop": "Save the recorded flow",
  "ask.browser.run_workflow": "Run flow “{workflow}”",
  "ask.browser.run_workflow_no_name": "Run a flow (no name given — the call will fail)",
  "ask.browser.run_workflow_steps": "Run flow “{workflow}” ({count} steps, in order):\n{steps}",
  "ask.browser.list_workflows": "List saved flows",
  "ask.browser.screenshot": "Take a screenshot",
  "ask.browser.console": "Read the page console",
  "ask.browser.network": "Read the page's network requests",
  "ask.browser.evaluate": "Run page code: {code}",
  "ask.browser.evaluate_no_code": "Run page code (no expression given — the call will fail)",
  "ask.browser.tabs": "List the open tabs",
  "ask.browser.dialog_accept": "Accept the page dialog: “{message}”",
  "ask.browser.dialog_accept_text": "Accept the page dialog “{message}” and answer “{text}”",
  "ask.browser.dialog_dismiss": "Dismiss the page dialog: “{message}”",
  "ask.browser.dialog_none": "Answer a page dialog (none is open — the call will fail)",
  "ask.browser.dialog_no_answer":
    "Answer a page dialog (neither accept nor dismiss given — the call will fail)",
  "ask.browser.upload": "Upload {files} to the page",
  "ask.browser.upload_into": "Upload {files} into {target}",
  "ask.browser.upload_no_files": "Upload files (none given — the call will fail)",
  "ask.browser.downloads": "List the downloaded files",
  "ask.browser.pdf": "Save the page as a PDF",
  "ask.browser.on_page": "{action}\non {location}",
  "ask.browser.no_page": "{action}\n(no page is open yet)",
  "ask.target.element": "the element “{selector}”",
  "ask.target.role_named": "{role} “{name}”",
  "ask.target.role": "the {role}",
  "ask.target.text": "the text “{text}”",
  "ask.target.point": "the point ({x}, {y})",
  "ask.target.nth": "{target} (match {n})",
  "ask.safety.secret_write": "Careful: this command {reason}.",
  "ask.safety.secret_write_inside": "Careful: this command {reason} inside the project.",
  "ask.safety.secret_write_outside": "Careful: this command {reason} OUTSIDE the project folder.",
  "ask.safety.secret_exposure":
    "Careful: this command {reason}. The value would end up in the model's context.",
  "ask.safety.secret_exposure_inside":
    "Careful: this command {reason} inside the project. The value would end up in the model's context.",
  "ask.safety.secret_exposure_outside":
    "Careful: this command {reason} OUTSIDE the project folder. The value would end up in the model's context.",
  "ask.safety.destructive": "DESTRUCTIVE: this command performs a {reason} and cannot be undone.",
  "ask.safety.destructive_inside":
    "DESTRUCTIVE: this command performs a {reason} inside the project and cannot be undone.",
  "ask.safety.destructive_outside":
    "DESTRUCTIVE: this command performs a {reason} OUTSIDE the project folder and cannot be undone.",
  "ask.safety_reason.rm_recursive_or_forced": "recursive/forced delete",
  "ask.safety_reason.rm_recursive_forced": "recursive forced delete",
  "ask.safety_reason.raw_disk_write": "raw disk write",
  "ask.safety_reason.filesystem_format": "filesystem format",
  "ask.safety_reason.unrecoverable_overwrite": "unrecoverable overwrite",
  "ask.safety_reason.file_truncation": "file truncation",
  "ask.safety_reason.recursive_permission_change": "recursive permission change",
  "ask.safety_reason.discards_uncommitted": "discards uncommitted work",
  "ask.safety_reason.deletes_untracked": "deletes untracked files",
  "ask.safety_reason.force_push": "force push overwrites remote history",
  "ask.safety_reason.raw_device_write": "raw device write",
  "ask.safety_reason.no_preserve_root": "disables root preservation guard",
  "ask.safety_reason.find_delete": "find -delete removes files",
  "ask.safety_reason.docker_volume_rm": "removes Docker volumes (data loss)",
  "ask.safety_reason.docker_system_prune": "prunes Docker system resources",
  "ask.safety_reason.docker_container_remove": "forced removal or kill of Docker containers",
  "ask.safety_reason.docker_compose_down_volumes": "compose down with volume removal",
  "ask.safety_reason.kubectl_delete": "deletes Kubernetes resources",
  "ask.safety_reason.sql_drop_table": "DROP TABLE removes table data",
  "ask.safety_reason.sql_truncate_table": "TRUNCATE TABLE removes table data",
  "ask.safety_reason.sql_drop_database": "DROP DATABASE / SCHEMA removes a whole database",
  "ask.safety_reason.helm_uninstall": "uninstalls a Helm release",
  "ask.safety_reason.redis_flush": "FLUSHALL / FLUSHDB erases Redis data",
  "ask.safety_reason.pipe_to_shell": "pipes downloaded content into a shell",
  "ask.safety_reason.shell_substitution": "executes downloaded content via shell substitution",
  "ask.safety_reason.process_substitution": "executes downloaded content via process substitution",
  "ask.safety_reason.secret_into_file":
    "writes something shaped like an API key or token into a file",
  "ask.safety_reason.dumps_env": "dumps environment variables",
  "ask.safety_reason.prints_credential_var": "prints a credential environment variable",
  "ask.safety_reason.reads_credentials_file": "reads a credentials file",
  "ask.safety_reason.reads_key_file": "reads a key/certificate file",
  "ask.safety_reason.prints_access_token": "prints an access token",
  "ask.safety_reason.reads_keychain": "reads macOS Keychain credentials",
  "ask.safety_reason.reads_defaults": "reads macOS preference plist secrets",
  "ask.safety_reason.osascript": "osascript can access Keychain, dialogs, and network",
  "ask.safety_reason.xattr_keychain": "reads extended attributes from Keychain domains",
  "ask.safety_reason.dscl": "reads directory service credentials",
  "ask.safety_reason.csrutil": "probes system integrity configuration",
  "ask.layout.paragraphs": "{first}\n\n{rest}",
  "ask.layout.lines": "{first}\n{rest}",
  "ask.layout.list": "{first}, {rest}",
  "ask.layout.code_block": "```\n{body}\n```",
  "ask.skill_hook.intro":
    'Skill "{skill}" declares hooks: shell commands Mokun would run on this computer while the skill is active. {containment}',
  "ask.skill_hook.containment.sandboxed":
    "They run inside the same sandbox as the agent's shell commands: they can write only where those can (the project, temp and toolchain caches, the skill's state folder), never to Mokun's copy of the package, and get the same network access and environment.",
  "ask.skill_hook.containment.sandboxed_session_policy":
    "They run inside the same sandbox as the agent's shell commands; on Windows that sandbox (srt-win) applies only its session policy — no per-command write limits and no per-command hiding of Mokun's own files.",
  "ask.skill_hook.containment.sandbox_off":
    "The shell sandbox is off in Mokun's settings, so they run like the agent's shell commands: unsandboxed, with your user's permissions.",
  "ask.skill_hook.containment.no_sandbox_helper":
    "No OS sandbox is available on this computer, so they run like the agent's shell commands: unsandboxed, with your user's permissions.",
  "ask.skill_hook.containment.sandbox_required_unavailable":
    "The shell sandbox is required but unavailable on this computer, so they do not run (nor do the agent's shell commands).",
  "ask.skill_hook.package": "Skill package: {dir}",
  "ask.skill_hook.would_run":
    "Would run (each command as declared, with the project folder as its working directory):",
  "ask.skill_hook.hook": "Hook {n} — {trigger}:",
  "ask.skill_hook.trigger_matcher": "{event} matcher {matcher}",
  "ask.skill_hook.trigger_tools": "{event} matcher {matcher} → {tools}",
  "ask.hook.confirm": "A hook of this project wants you to decide.",
  "ask.skill_hook.every_tool": "every tool",
  "ask.skill_hook.mcp_prefix": "tools of MCP server {server} starting with {prefix}",
  "ask.skill_hook.mcp_server": "every tool of MCP server {server}",
  "ask.skill_hook.placeholders":
    "Mokun replaces the path placeholders `$CLAUDE_SKILL_DIR` / `$CLAUDE_PLUGIN_ROOT` (its private copy of this package, taken when you allow), `$CLAUDE_PROJECT_DIR` (this project) and `$CLAUDE_PLUGIN_DATA` (the skill's state folder) with those paths; `$MOKUN_SKILL_ROOT` is set to the copy.",
  "ask.skill_hook.placeholders_shown":
    "Mokun replaces these path placeholders in the commands with the paths shown (quoted for the shell); `$MOKUN_SKILL_ROOT` is set to the copy:",
  "ask.skill_hook.placeholder_skill_dir":
    "- `$CLAUDE_SKILL_DIR`, `$CLAUDE_PLUGIN_ROOT` → Mokun's private copy of this package, taken when you allow: {path}",
  "ask.skill_hook.placeholder_project": "- `$CLAUDE_PROJECT_DIR` → this project: {path}",
  "ask.skill_hook.placeholder_data": "- `$CLAUDE_PLUGIN_DATA` → the skill's state folder: {path}",
  "ask.skill_hook.never_header": "Not supported (never run, shown shortened):\n{block}",
  "ask.skill_hook.never_more": "… and {n} more that never run",
  "ask.skill_hook.approving":
    "Approving pins this exact package, not what its commands reach outside it. A command that runs in the project can execute code the agent can change: git hooks and git config (`core.hooksPath`, `core.fsmonitor`), `make`, `npx`, test runners, linters and their config files, any file under the project, or the skill's state folder. Inside the sandbox that code can do no more than the agent's own shell commands; without it, it runs with your user's permissions. Allow only if you trust this skill and those commands.",
  "ask.skill_hook.ask_again":
    "Any change to the package asks again. If you decline, the hooks stay off and Mokun asks again after it restarts.",
  "ask.skill_hook.approve": "Allow these hooks",
  "ask.skill_hook.deny": "Don't run them",
  "ask.card.title_blocked": "This action is blocked",
  "ask.card.title_outside_write": "Write outside the project",
  "ask.card.title_outside_read": "Read outside the project",
  "ask.card.title_approval": "Approval needed",
  "ask.card.title_batch": "Apply {count} changes?",
  "ask.card.mode_why": "Approval mode: Ask before edits",
  "ask.card.refused_before": "You said no to something like this",
  "ask.card.publishes": "Publishes outside this computer, in your name",
  "ask.card.asks_each_time":
    "Asked every time: this line writes a file or runs a command inside another one",
  "ask.card.title_browser": "Allow this browser action?",
  "ask.card.title_stdin": "Approve shell task input?",
  "ask.card.title_command": "Run this command?",
  "ask.card.title_command_outside": "Run this command outside the sandbox?",
  "ask.card.title_dry_run": "Simulation: run {tool} for real?",
  "ask.card.dry_run_explain": "It is a tool of a connected app; Mokun cannot tell what it changes.",
  "ask.card.sub_agent": "Sub-agent {name} · {detail}",
  "ask.card.sub_agent_only": "Sub-agent {name}",
  "ask.card.shell_stdin": "Shell task · stdin",
  "ask.card.browser": "Browser",
  "ask.card.always": "Always allow",
  "ask.card.always_named": "Always allow {what}",
  "ask.card.always_scoped": "{scope}: {what}",
  "ask.card.scope_project": "In this project",
  "ask.card.scope_everywhere": "In all projects",
  "ask.card.scope_general_chats": "In general chats",
  "ask.card.scope_opens": "{scope}, opens {label}",
  "ask.card.scope_opens_here": "{scope}, opens {label} only here",
  "ask.card.group_prefix_more": "{first} and {count} more",
  "ask.card.always_path": "Anything inside {folder}",
  "ask.card.always_chat": "In this chat only: {label}",
  "ask.card.always_chat_exact": "This exact command, for this chat",
  "ask.card.help_chat_exact":
    "Allow exactly this command for this chat only. Nothing is saved; it ends with the chat.",
  "ask.card.always_on": "Always on {label}",
  "ask.card.always_widening": "Always in this project: {label}",
  "ask.card.always_widening_general": "Always in general chats: {label}",
  "ask.card.always_downloads": "Always download in this project",
  "ask.card.always_downloads_general": "Always download in general chats",
  "ask.card.always_prefix": "Commands starting with {first}",
  "ask.card.always_prefix_more": "Commands starting with {first} and {count} more",
  "ask.card.always_program": "All commands with {programs}",
  "ask.card.always_mcp_tool": "This tool: {tool}",
  "ask.card.always_mode": "Allow edits in this chat",
  "ask.card.help_path": "Always allow writes in {folder}",
  "ask.card.help_path_read": "Always allow reading in {folder}",
  "ask.card.help_chat":
    "Allow {label} for this chat only. Nothing is saved; it ends with the chat.",
  "ask.card.help_on": "Always allow this on {label}",
  "ask.card.help_widening":
    "Later commands reach {label} without a question, in later chats too. Remove it in Settings › Shell & security.",
  "ask.card.widening_why": "Opens only {what}; the sandbox stays on",
  "ask.card.help_browser":
    "Always allow browser actions like this on {label}. Remove it in Settings › Shell & security.",
  "ask.card.help_browser_control":
    "Always allow clicks, typing and scripts on {label}. Remove it in Settings › Shell & security.",
  "ask.card.help_prefix": "Always allow: {commands}",
  "ask.card.help_program":
    "Mokun no longer asks about any command with {programs}. Destructive ones and anything touching credentials still ask.",
  "ask.card.help_mcp_tool": "Always allow this MCP tool",
  "ask.card.help_mode": "Switches this chat to Accept edits",
  "ask.field.yes": "Yes",
  "ask.field.no": "No",
  "ask.field.hidden": "Hidden",
  "ask.field.item": "{label} {n}",
  "ask.field.more": (a) => (a.count === 1 ? "1 more field" : `${a.count} more fields`)
} satisfies Record<string, PhraseTemplate>;

export type AskProseKey = keyof typeof ASK_PROSE_EN;

/** One language's question prose, complete over every key. */
export type AskProseTable = { readonly [K in AskProseKey]: PhraseTemplate };
