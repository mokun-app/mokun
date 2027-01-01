/**
 * The name an MCP server of a Claude plugin runs under in Mokun, and how the
 * plugin's own texts, hooks and agents spell it. One owner for both, so what a
 * plugin writes always names the server it brought.
 */

import { trimEnds } from "../utils/char-trim.js";

/** MCP server name a plugin's server gets in Mokun (`<plugin>-<server>`, id-safe). */
export function pluginMcpServerName(pluginName: string, serverName: string): string {
  const safe = (text: string) => trimEnds(text.toLowerCase().replace(/[^a-z0-9-]+/g, "-"), "-");
  return `${safe(pluginName)}-${safe(serverName)}`;
}

/** Claude's `plugin_<plugin>_<server>`; a plugin name is kebab-case, a server name may hold `_`. */
const PLUGIN_SERVER_RE = /^plugin_([A-Za-z0-9-]+)_(.+)$/;

/** The server part of `mcp__<server>__<tool>` as Mokun names that server. */
export function mokunMcpServerName(claudeServer: string): string {
  const plugin = PLUGIN_SERVER_RE.exec(claudeServer);
  return plugin ? pluginMcpServerName(plugin[1]!, plugin[2]!) : claudeServer;
}
