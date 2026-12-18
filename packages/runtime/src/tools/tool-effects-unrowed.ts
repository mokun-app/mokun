/**
 * What a builtin without an effect row does besides observing, declared once for
 * ask mode and plan mode:
 *  - `runsProjectCode` — starts the user's tests, build, dev server or a page of
 *    the project; ask mode asks before it.
 *  - `changesUserState` — persists instructions or a skill every later chat loads,
 *    types into a running shell; ask mode asks before it.
 *  - `mokunInternal` — touches neither the user's files nor their code: Mokun's own
 *    stores (memory, index, generated images), the chat's own tool set, another chat
 *    (which keeps its own permission rules), the task Mokun itself started, a
 *    sub-agent whose every call runs through the same permission chain. Ask mode
 *    does not ask.
 * A builtin in neither this table, the read-only list nor `TOOL_EFFECTS` asks in
 * ask mode (fail closed), and `tool-effects-read-only.test.ts` fails on it.
 */
export const BUILTIN_EFFECT_WITHOUT_ROW: Readonly<
  Record<string, "runsProjectCode" | "changesUserState" | "mokunInternal">
> = {
  shell_stdin: "changesUserState",
  synthesize_skill: "changesUserState",
  update_project_instructions: "changesUserState",
  workspace_verify_project: "runsProjectCode",
  workspace_web_smoke: "runsProjectCode",
  workspace_browser_verify: "runsProjectCode",
  workspace_environment_check: "runsProjectCode",
  workspace_package_security_check: "runsProjectCode",
  scip_index_workspace: "mokunInternal",
  shell_kill: "mokunInternal",
  extract_memory: "mokunInternal",
  send_session_message: "mokunInternal",
  // Loads a connector the user set up and switched on into this chat's tools; one not
  // connected yet asks inside the handler ("Connect …?"), each tool call asks on its own.
  enable_mcp_server: "mokunInternal",
  // An admitted call runs as its inner `mcp_*` tool; the wrapper only answers or asks consent.
  call_mcp_tool: "mokunInternal",
  // Its calls run as their inner `mcp_*` tools through the nested-call channel.
  run_mcp_script: "mokunInternal",
  spawn_subagent: "mokunInternal",
  subagent_task: "mokunInternal"
};
