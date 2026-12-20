/**
 * The one ChatGPT plan session of this machine's user: the gateways that send
 * its token and the IPC handlers that sign in and out share it. The sign-in is
 * per user (one file in the Mokun config dir), not per chat.
 */

import { openInBrowser } from "../../mcp/oauth-provider.js";
import { sharedSealingStore } from "../../utils/os-secret-store.js";
import { mokunConfigDir } from "../../tools/document/config-dir.js";
import { CHATGPT_PLAN_PREFERRED_PORT } from "./chatgpt-plan-callback-server.js";
import {
  ChatgptPlanCredentialStore,
  chatgptPlanCredentialsPath
} from "./chatgpt-plan-credentials.js";
import { ChatgptPlanSession } from "./chatgpt-plan-session.js";

let shared: ChatgptPlanSession | undefined;

export function chatgptPlanSession(): ChatgptPlanSession {
  shared ??= new ChatgptPlanSession({
    store: new ChatgptPlanCredentialStore(
      chatgptPlanCredentialsPath(mokunConfigDir()),
      sharedSealingStore(mokunConfigDir())
    ),
    fetch: (url, init) => fetch(url, init),
    openUrl: openInBrowser,
    preferredPort: CHATGPT_PLAN_PREFERRED_PORT
  });
  return shared;
}

/** Tests inject a session on a temp dir; `undefined` restores the default. */
export function replaceChatgptPlanSession(session: ChatgptPlanSession | undefined): void {
  shared = session;
}
