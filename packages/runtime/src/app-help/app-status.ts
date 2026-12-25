/**
 * What `mokun_app_status` tells the model about this user's Mokun: the host
 * fills a snapshot of setting values and states, and only the fields typed
 * here reach the model — never a key, token, address, file path or text the
 * user wrote. A new field joins only if it answers "how is my app set up".
 */

import { platformName } from "../platform/platform-name.js";
import { RELEASE_VERSION } from "../contracts/release-version.js";
import { truncate } from "../utils/text-utils.js";

/** How a connector stands for this chat's project. */
export type AppConnectorState = "connected" | "needs_sign_in" | "failed" | "starting" | "off";

export interface AppStatusSnapshot {
  surface: "chat" | "code";
  model?: { id: string; provider?: string; local: boolean };
  /** Providers that have at least one model in the composer (provider ids, sorted). */
  providers?: string[];
  thinking?: string;
  approvalMode?: string;
  /** The OS sandbox for shell commands in this project. */
  sandbox?: "off" | "prefer" | "require";
  writeReview?: "off" | "risky" | "all";
  memory: boolean;
  skills: { enabled: boolean; installed: number; turnedOff: number };
  connectors: { enabled: boolean; servers: Array<{ name: string; state: AppConnectorState }> };
  notifications?: string;
  agentsPaused?: boolean;
}

/** @provenance cap — a connector is named in a line, not a paragraph. */
const MAX_CONNECTOR_NAME_CHARS = 60;

/** The tool result: the snapshot's allowlisted fields plus the release and the computer. */
export function renderAppStatus(
  snapshot: AppStatusSnapshot,
  platform: NodeJS.Platform = process.platform
): string {
  const { model, skills, connectors } = snapshot;
  return JSON.stringify({
    success: true,
    app: { version: RELEASE_VERSION, platform: platformName(platform) },
    surface: snapshot.surface,
    ...(model
      ? {
          model: {
            id: model.id,
            ...(model.provider ? { provider: model.provider } : {}),
            local: model.local
          }
        }
      : {}),
    ...(snapshot.providers ? { providers: [...snapshot.providers] } : {}),
    ...(snapshot.thinking ? { thinking: snapshot.thinking } : {}),
    ...(snapshot.approvalMode ? { approvalMode: snapshot.approvalMode } : {}),
    ...(snapshot.sandbox ? { sandbox: snapshot.sandbox } : {}),
    ...(snapshot.writeReview ? { writeReview: snapshot.writeReview } : {}),
    memory: snapshot.memory,
    skills: {
      enabled: skills.enabled,
      installed: skills.installed,
      turnedOff: skills.turnedOff
    },
    connectors: {
      enabled: connectors.enabled,
      servers: connectors.servers.map((server) => ({
        name: truncate(server.name, MAX_CONNECTOR_NAME_CHARS),
        state: server.state
      }))
    },
    ...(snapshot.notifications ? { notifications: snapshot.notifications } : {}),
    ...(snapshot.agentsPaused !== undefined ? { agentsPaused: snapshot.agentsPaused } : {})
  });
}
