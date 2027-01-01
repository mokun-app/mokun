import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { devServersOfSession } from "../../tools/browser-pane/browser-pane-dev-origins.js";
import { expandShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { isLoopbackHostname } from "../../utils/loopback-host.js";
import { extractUrlsAndDomains } from "./named-urls.js";
import { asksOwnServersOnly, serversLeftRunning, type OwnServers } from "./own-server-requests.js";
import { shellCommandOfCall } from "./result-origin.js";
import { NAMES_DOWNLOADER } from "./shell-retrieval.js";
import type { ArrivingCall } from "./tainted-sources.js";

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

  /** Whether every download the line names comes from one of these servers. */
  sentAll({ toolName, argumentsJson, content, workspaceRoot }: ArrivingCall): boolean {
    const args = parseNormalizedToolArguments(argumentsJson || "{}");
    const command = shellCommandOfCall(toolName, args, content);
    if (command === undefined) return false;
    const requests = expandShellCommandSegments(command).filter((segment) =>
      NAMES_DOWNLOADER.test(segment)
    );
    return (
      requests.length > 0 &&
      extractUrlsAndDomains(command).domains.every(isLoopbackHostname) &&
      asksOwnServersOnly(command, requests, () => this.running(workspaceRoot))
    );
  }

  running(workspaceRoot: string | undefined): ReturnType<OwnServers> {
    if (!workspaceRoot) return this.leftRunning;
    return [...this.leftRunning, ...devServersOfSession(workspaceRoot, this.sessionId)];
  }
}
