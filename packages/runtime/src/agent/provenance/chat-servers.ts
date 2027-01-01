import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { devServersOfSession } from "../../tools/browser-pane/browser-pane-dev-origins.js";
import { serversLeftRunning, type OwnServers } from "./own-server-requests.js";
import { shellCommandOfCall } from "./result-origin.js";

/** How many servers a chat's lines left running are remembered. @provenance cap */
const MAX_REMEMBERED_SERVERS = 32;

/**
 * The servers that answer as the project itself: those the chat's running shell tasks listen on,
 * and those an earlier line of the chat left behind with `&`, which no task lists.
 */
export class ChatServers {
  private leftRunning: ReturnType<OwnServers> = [];

  constructor(private readonly sessionId: string) {}

  noteCall(toolName: string, argumentsJson: string, content: string): void {
    const args = parseNormalizedToolArguments(argumentsJson || "{}");
    const command = shellCommandOfCall(toolName, args, content);
    if (command === undefined) return;
    this.leftRunning = [...this.leftRunning, ...serversLeftRunning(command)].slice(
      -MAX_REMEMBERED_SERVERS
    );
  }

  running(workspaceRoot: string | undefined): ReturnType<OwnServers> {
    if (!workspaceRoot) return this.leftRunning;
    return [...this.leftRunning, ...devServersOfSession(workspaceRoot, this.sessionId)];
  }
}
