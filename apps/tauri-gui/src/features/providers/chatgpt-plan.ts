/**
 * Wire shape of the ChatGPT-plan sign-in (`getChatgptPlanStatus` and its three
 * siblings) and the action port the provider card drives. The runtime owns the
 * OAuth flow; the client only reads the status and issues the four commands.
 */

import { isRecord } from "../../domain/is-record.js";

export const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

const STATES = ["signed_out", "signing_in", "signed_in", "needs_reauth"] as const;

export type ChatgptPlanState = (typeof STATES)[number];

export interface ChatgptPlanStatus {
  state: ChatgptPlanState;
  email?: string;
  /** False = signed in, but the user did not grant plan usage. */
  planUsageEnabled: boolean;
  error?: string;
  usageUrl: string;
  /** Authorize link of the open sign-in; present only while `signing_in`. */
  signInUrl?: string;
}

export interface ChatgptPlanSignInParams {
  openBrowser?: boolean;
}

export interface ChatgptPlanActions {
  status: () => Promise<ChatgptPlanStatus>;
  /** `openBrowser: false` starts the sign-in and waits without opening a browser. */
  signIn: (params?: ChatgptPlanSignInParams) => Promise<ChatgptPlanStatus>;
  cancel: () => Promise<ChatgptPlanStatus>;
  signOut: () => Promise<ChatgptPlanStatus>;
  openUrl: (url: string) => void;
}

function isState(value: unknown): value is ChatgptPlanState {
  return (STATES as readonly unknown[]).includes(value);
}

/** Only an https link is handed to the OS opener; anything else falls back to the known page. */
function usageUrlFrom(value: unknown): string {
  return typeof value === "string" && value.startsWith("https://") ? value : CHATGPT_USAGE_URL;
}

export function readChatgptPlanStatus(value: unknown): ChatgptPlanStatus | null {
  if (!isRecord(value) || !isState(value.state)) return null;
  return {
    state: value.state,
    ...(typeof value.email === "string" && value.email.length > 0 ? { email: value.email } : {}),
    planUsageEnabled: value.planUsageEnabled === true,
    ...(typeof value.error === "string" && value.error.length > 0 ? { error: value.error } : {}),
    usageUrl: usageUrlFrom(value.usageUrl),
    ...(typeof value.signInUrl === "string" && value.signInUrl.startsWith("https://")
      ? { signInUrl: value.signInUrl }
      : {})
  };
}

/** `signOutChatgptPlan` answers `{ status, revoked }`; only the status is shown. */
export function readChatgptSignOutResult(value: unknown): ChatgptPlanStatus | null {
  return isRecord(value) ? readChatgptPlanStatus(value.status) : null;
}
