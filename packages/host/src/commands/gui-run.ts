import path from "node:path";

import { parseListenPort } from "../gui/listen-port.js";

/** `mokun gui run [--workspace <dir>] [--port <n>] [--companion]`; `args` = the full argv. */
export async function runGuiRunCommand(args: string[], configDir: string): Promise<number> {
  console.error(`[mokun] gui run starting pid=${process.pid}`);
  // --companion / MOKUN_COMPANION=1: the phone's gateway, not a runtime (bind: MOKUN_COMPANION_BIND).
  const companion = args.includes("--companion") || process.env.MOKUN_COMPANION === "1";
  const workspaceIdx = args.indexOf("--workspace");
  const portIdx = args.indexOf("--port");
  const guiOpts: import("../gui-server.js").GuiServerOptions = {};
  const wsArg = workspaceIdx >= 0 ? args[workspaceIdx + 1] : "";
  const chatSurface = companion || process.env.MOKUN_GUI_MODE === "chat";
  if (wsArg) {
    guiOpts.workspace = wsArg;
  } else if (chatSurface) {
    // Generic chat has no project folder: land in the shared Chat Workspace
    // instead of the sidecar bundle cwd (which would scatter chats/ there).
    guiOpts.workspace = path.join(configDir, "Chat Workspace");
  }
  const portArg = portIdx >= 0 ? args[portIdx + 1] : "";
  if (portArg) guiOpts.port = parseListenPort(portArg);
  if (!companion) return (await import("../gui-server.js")).runGuiServer(guiOpts);
  await (await import("../gui/companion-gateway.js")).runCompanionGateway(guiOpts);
  return 0;
}
