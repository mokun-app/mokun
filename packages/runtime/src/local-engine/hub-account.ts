/**
 * The user's sign-in at Hugging Face, needed only for models whose publisher
 * asks for an agreement first. Everything else is asked for without it.
 *
 * Mokun is a public client without a secret: Hugging Face reads who is asking
 * from the file at `HUB_CLIENT_ID`. The sign-in is one sealed file for all
 * processes of this user, read again before each use, because another one may
 * have renewed or ended it.
 */

import path from "node:path";

import { mokunConfigDir } from "../tools/document/config-dir.js";
import {
  createPkcePair,
  randomUrlToken,
  SignInWaitEnded,
  startCallbackServer
} from "../utils/oauth-loopback.js";
import { sharedSealingStore } from "../utils/os-secret-store.js";
import { logRuntimeEvent } from "../utils/runtime-log.js";
import { SealedRecordFile } from "../utils/sealed-record-file.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import { HUB_ANSWER_TIMEOUT_MS, HUB_ORIGIN, HubError, type HubFetch } from "./hub-library.js";

/** `marketing/mokun_website/oauth/client.json`, as published. */
export const HUB_CLIENT_ID = "https://mokun.app/oauth/client.json";
export const HUB_CALLBACK_PATH = "/callback";
/** Files of public models the user was let in to; no private ones. */
const SCOPES = "openid profile gated-repos";

/** The user may take their time in the browser (password manager, 2FA).
 * @provenance design */
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;
/** Renewed this long before it ends, so no request starts on a dying token.
 * @provenance design */
const RENEW_BEFORE_MS = 5 * 60_000;

export type HubSignInFailure =
  /** The user said no on the website. */
  | "declined"
  | "timed-out"
  | "unreachable"
  /** Hugging Face ended the sign-in. */
  | "expired"
  /** No key store, and the user did not allow a key kept on this computer. */
  | "no-safe-place";

export interface HubAccountStatus {
  state: "signed-out" | "signing-in" | "signed-in";
  /** The user's name on Hugging Face. */
  name?: string;
  /** Why nobody is signed in, when that was not the user's doing. */
  failure?: HubSignInFailure;
}

export interface HubSignIn {
  name: string;
  accessToken: string;
  refreshToken?: string;
  /** Absent when the server names no end. */
  expiresAt?: number;
}

function parseSignIn(value: unknown): HubSignIn | undefined {
  const record = asRecord(value);
  const name = asNonEmptyString(record?.name);
  const accessToken = asNonEmptyString(record?.accessToken);
  const refreshToken = asNonEmptyString(record?.refreshToken);
  if (!name || !accessToken) return undefined;
  return {
    name,
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
    ...(typeof record?.expiresAt === "number" ? { expiresAt: record.expiresAt } : {})
  };
}

export function hubSignInFile(configDir = mokunConfigDir()): SealedRecordFile<HubSignIn> {
  return new SealedRecordFile({
    file: path.join(configDir, "hugging-face.json"),
    label: "hugging-face",
    keyAccount: "hugging-face-data-key",
    secretStore: () => sharedSealingStore(configDir),
    parse: parseSignIn
  });
}

export interface HubAccountDeps {
  store: Pick<SealedRecordFile<HubSignIn>, "canKeep" | "read" | "write" | "remove">;
  /** Absent in a process that only uses the sign-in. */
  openUrl?: (url: string) => void;
  fetch?: HubFetch;
}

class SignInFailed extends Error {
  constructor(readonly failure: HubSignInFailure) {
    super(failure);
    this.name = "SignInFailed";
  }
}

function failureOf(error: unknown): HubSignInFailure | undefined {
  if (error instanceof SignInFailed) return error.failure;
  if (error instanceof SignInWaitEnded) {
    return error.reason === "timed_out" ? "timed-out" : undefined;
  }
  return "unreachable";
}

/** One line per step in the runtime log; never a token or a code. */
const log = (message: string): void => logRuntimeEvent("hugging-face", message);

export class HubAccount {
  private held: HubSignIn | undefined;
  private attempt: { stop: AbortController; done: Promise<void> } | undefined;
  private failure: HubSignInFailure | undefined;
  private renewing: Promise<string | undefined> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: HubAccountDeps) {}

  status(): HubAccountStatus {
    if (this.attempt) return { state: "signing-in" };
    if (this.held) return { state: "signed-in", name: this.held.name };
    return { state: "signed-out", ...(this.failure ? { failure: this.failure } : {}) };
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /** Reads the stored sign-in, which another process may have changed. */
  async load(): Promise<void> {
    if (!this.deps.store.canKeep()) return;
    const stored = await this.deps.store.read();
    const isSame =
      stored?.accessToken === this.held?.accessToken && stored?.name === this.held?.name;
    if (isSame) return;
    this.held = stored;
    if (stored) this.failure = undefined;
    this.changed();
  }

  /** Opens the browser and returns; how it went shows in the status. */
  signIn(): void {
    if (this.attempt) return;
    this.failure = undefined;
    if (!this.deps.store.canKeep()) {
      this.failure = "no-safe-place";
      this.changed();
      return;
    }
    const stop = new AbortController();
    const done = this.runSignIn(stop.signal)
      .catch((error: unknown) => {
        this.failure = failureOf(error);
        log(`sign-in ended: ${unknownErrorMessage(error)}`);
      })
      .finally(() => {
        this.attempt = undefined;
        this.changed();
      });
    this.attempt = { stop, done };
    this.changed();
  }

  async cancelSignIn(): Promise<void> {
    this.attempt?.stop.abort();
    await this.attempt?.done;
  }

  private async runSignIn(signal: AbortSignal): Promise<void> {
    const server = await startCallbackServer({
      port: 0,
      path: HUB_CALLBACK_PATH,
      connected: "Hugging Face is connected. You can return to Mokun."
    });
    try {
      if (signal.aborted) throw new SignInWaitEnded("cancelled");
      signal.addEventListener("abort", () => server.close(), { once: true });
      const { verifier, challenge } = createPkcePair();
      const state = randomUrlToken();
      const waiting = server.waitForCallback(state, SIGN_IN_TIMEOUT_MS);
      this.deps.openUrl?.(authorizeUrl(server.redirectUri, state, challenge));
      const callback = await waiting;
      if (callback.kind === "error") {
        log(`the browser came back with ${callback.error}`);
        throw new SignInFailed(callback.error === "access_denied" ? "declined" : "unreachable");
      }
      const answer = await this.tokens({
        grant_type: "authorization_code",
        code: callback.code,
        code_verifier: verifier,
        redirect_uri: server.redirectUri
      });
      if (!answer) throw new SignInFailed("unreachable");
      await this.keep({ ...answer, name: await this.nameOf(answer.accessToken) });
      log("signed in");
    } finally {
      server.close();
    }
  }

  /** Ends the sign-in at Hugging Face when it answers, and here in any case. */
  async signOut(): Promise<void> {
    await this.cancelSignIn();
    await this.load();
    const held = this.held;
    await this.forget();
    if (!held) return;
    try {
      await this.post("revoke", { token: held.refreshToken ?? held.accessToken });
    } catch (error) {
      noteSuppressedError("hub-account.revoke", error, "best-effort");
    }
  }

  /** The token to send, renewed when it is about to end; undefined when nobody is signed in. */
  async accessToken(): Promise<string | undefined> {
    await this.load();
    const { accessToken, expiresAt } = this.held ?? {};
    if (!accessToken || !expiresAt || expiresAt - RENEW_BEFORE_MS > Date.now()) return accessToken;
    return this.renew(accessToken);
  }

  /** Another token after this one was refused; undefined ends the sign-in. */
  renew(refused: string): Promise<string | undefined> {
    this.renewing ??= this.runRenew(refused).finally(() => {
      this.renewing = undefined;
    });
    return this.renewing;
  }

  private async runRenew(refused: string): Promise<string | undefined> {
    await this.load();
    const { held } = this;
    if (!held || held.accessToken !== refused) return held?.accessToken;
    const answer =
      held.refreshToken &&
      (await this.tokens({ grant_type: "refresh_token", refresh_token: held.refreshToken }));
    if (answer) {
      await this.keep({ refreshToken: held.refreshToken!, ...answer, name: held.name });
      return answer.accessToken;
    }
    // Two processes may renew at once; the refresh token is spent by the first.
    await this.load();
    if (this.held && this.held.accessToken !== refused) return this.held.accessToken;
    log("the sign-in has ended");
    await this.forget("expired");
    return undefined;
  }

  private async keep(signIn: HubSignIn): Promise<void> {
    this.held = signIn;
    this.failure = undefined;
    await this.deps.store.write(signIn);
    this.changed();
  }

  private async forget(failure?: HubSignInFailure): Promise<void> {
    this.held = undefined;
    this.failure = failure;
    await this.deps.store.remove();
    this.changed();
  }

  private post(endpoint: "token" | "revoke", form: Record<string, string>): Promise<Response> {
    return (this.deps.fetch ?? fetch)(`${HUB_ORIGIN}/oauth/${endpoint}`, {
      method: "POST",
      headers: { accept: "application/json" },
      body: new URLSearchParams({ client_id: HUB_CLIENT_ID, ...form }),
      signal: AbortSignal.timeout(HUB_ANSWER_TIMEOUT_MS)
    });
  }

  /** Undefined when the hub refuses the grant; throws when it does not answer. */
  private async tokens(form: Record<string, string>): Promise<Omit<HubSignIn, "name"> | undefined> {
    const response = await this.post("token", form);
    if (response.status === 400 || response.status === 401) {
      const code = asNonEmptyString(asRecord(await refusalBody(response))?.error);
      log(`the hub refused the ${form.grant_type} grant${code ? ` (${code})` : ""}`);
      return undefined;
    }
    const body = response.ok ? asRecord(await response.json()) : undefined;
    const accessToken = asNonEmptyString(body?.access_token);
    const refreshToken = asNonEmptyString(body?.refresh_token);
    if (!accessToken) throw new HubError("unreachable", `No token: answered ${response.status}`);
    const seconds = body?.expires_in;
    return {
      accessToken,
      ...(refreshToken ? { refreshToken } : {}),
      ...(typeof seconds === "number" ? { expiresAt: Date.now() + seconds * 1000 } : {})
    };
  }

  private async nameOf(accessToken: string): Promise<string> {
    const response = await (this.deps.fetch ?? fetch)(`${HUB_ORIGIN}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(HUB_ANSWER_TIMEOUT_MS)
    });
    const body = response.ok ? asRecord(await response.json()) : undefined;
    const name = asNonEmptyString(body?.preferred_username) ?? asNonEmptyString(body?.name);
    if (!name) throw new HubError("unreachable", `No account: answered ${response.status}`);
    return name;
  }
}

/** Why the hub refused, for the log alone; a refusal without JSON counts the same. */
async function refusalBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    noteSuppressedError("hub-account.refusal", error, "probe");
    return undefined;
  }
}

function authorizeUrl(redirectUri: string, state: string, challenge: string): string {
  const query = new URLSearchParams({
    client_id: HUB_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  });
  return `${HUB_ORIGIN}/oauth/authorize?${query.toString()}`;
}

/**
 * Sends the sign-in along, to the hub alone: a file's request is passed on to
 * another server, and `fetch` drops the header on the way there.
 */
export function withHubAccess(
  account: Pick<HubAccount, "accessToken" | "renew">,
  fetchImpl: HubFetch = fetch
): HubFetch {
  return async (url, init) => {
    const token = new URL(url).origin === HUB_ORIGIN ? await account.accessToken() : undefined;
    if (!token) return fetchImpl(url, init);
    const ask = (bearer: string) => {
      const headers = new Headers(init?.headers);
      headers.set("authorization", `Bearer ${bearer}`);
      return fetchImpl(url, { ...init, headers });
    };
    const response = await ask(token);
    // 403 is a model the user was not let in to; 401 a token that no longer counts.
    const next = response.status === 401 ? await account.renew(token) : undefined;
    if (!next || next === token) return response;
    await response.body?.cancel();
    return ask(next);
  };
}
