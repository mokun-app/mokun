/** One browser sign-in, from the authorization link to a verified registration. */

import type { ChatgptPlanRegistration } from "./chatgpt-plan-credentials.js";
import { signInFailure } from "./chatgpt-plan-copy.js";
import { fetchJwks, verifyIdToken, type OidcDocument } from "./chatgpt-plan-identity.js";
import {
  buildAuthorizeUrl,
  describeExchangeFailure,
  exchangeAuthorizationCode,
  hasPlanScope,
  type FetchLike
} from "./chatgpt-plan-protocol.js";
import { createPkcePair, randomUrlToken, type CallbackServer } from "../../utils/oauth-loopback.js";
import { logRuntimeEvent } from "../../utils/runtime-log.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * The user may take their time in the browser (password manager, 2FA).
 * @provenance design
 */
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

/** One line per sign-in step in the runtime log (stderr): where an attempt stopped, never a token or a code. */
export const logSignIn = (message: string): void => logRuntimeEvent("chatgpt-plan", message);

export interface SignInAttempt {
  agentHostId: string;
  /** The account signed in before, whose registration is used again. */
  known: ChatgptPlanRegistration | undefined;
  request: FetchLike;
  oidcDocument: () => Promise<OidcDocument>;
  /** Hands out the authorization link: to the status, and to the browser. */
  announceUrl: (url: string) => void;
}

export async function runSignIn(
  server: CallbackServer,
  attempt: SignInAttempt
): Promise<ChatgptPlanRegistration> {
  const { agentHostId, known, request } = attempt;
  const { verifier, challenge } = createPkcePair();
  const state = randomUrlToken();
  const nonce = randomUrlToken();
  const url = buildAuthorizeUrl({
    ...(known ? { clientId: known.clientId } : {}),
    agentHostId,
    redirectUri: server.redirectUri,
    state,
    nonce,
    codeChallenge: challenge,
    ...(known?.idToken ? { idTokenHint: known.idToken } : {}),
    ...(known?.email ? { loginHint: known.email } : {}),
    ...(known && !hasPlanScope(known.tokens) ? { forceConsent: true } : {})
  });
  const waiting = server.waitForCallback(state, SIGN_IN_TIMEOUT_MS);
  waiting.catch((error: unknown) =>
    noteSuppressedError("chatgpt-plan-session.wait", error, "probe")
  );
  attempt.announceUrl(url);
  const callback = await waiting;
  logSignIn(
    callback.kind === "code"
      ? "browser returned with an authorization code"
      : `browser returned with an error: ${callback.error}`
  );
  if (callback.kind === "error") {
    throw callback.error === "access_denied"
      ? signInFailure("chatgpt.signin.declined")
      : signInFailure("chatgpt.signin.not_finished", { reason: callback.error });
  }
  const clientId = known?.clientId ?? callback.clientId;
  if (!clientId) throw signInFailure("chatgpt.signin.no_client");
  if (known && callback.clientId && callback.clientId !== known.clientId) {
    throw signInFailure("chatgpt.signin.other_registration");
  }
  const tokens = await exchangeAuthorizationCode(request, {
    clientId,
    code: callback.code,
    verifier,
    redirectUri: server.redirectUri,
    now: Date.now()
  }).catch((error: unknown) => {
    throw describeExchangeFailure(error);
  });
  if (!tokens.idToken) throw signInFailure("chatgpt.signin.no_id_token");
  const { jwksUri } = await attempt.oidcDocument();
  const identity = verifyIdToken(tokens.idToken, {
    keys: await fetchJwks(request, jwksUri),
    clientId,
    nonce,
    now: Date.now()
  });
  if (known && known.subject !== identity.subject) {
    throw signInFailure("chatgpt.signin.other_account");
  }
  logSignIn(
    `signed in; plan usage ${hasPlanScope(tokens) ? "granted" : "not granted"} (scopes: ${tokens.scopes.join(" ")})`
  );
  return {
    clientId,
    subject: identity.subject,
    ...(identity.email ? { email: identity.email } : {}),
    idToken: tokens.idToken,
    tokens,
    savedAt: Date.now()
  };
}
