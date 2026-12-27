/**
 * Connecting to the user's own browser: finds the profile with the Mokun
 * extension, starts a relay, opens the extension's connect page there and waits
 * for the extension. With a stored pairing token the page connects without
 * asking; without one the user must press Allow, and the relay keeps waiting
 * between tool calls so the call after that attaches at once. A stored token
 * that no longer works (rotated in the extension) makes the page ask, and is
 * forgotten once the user answered without handing over a new one. Once the user
 * pressed Disconnect, the run they stopped does not connect again, and the next
 * connection asks them even with a token.
 */

import { spawn } from "node:child_process";
import { buildUserToolEnv } from "../../../platform/user-tool-env.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import {
  opClass,
  recordDuration,
  resolveDeadline,
  type DeadlineBounds
} from "../../../utils/learned-deadline.js";
import { currentObservedUserInput } from "../../../utils/tool-call-context.js";
import {
  BrowserConnectError,
  type BrowserPaneConnection,
  type BrowserPaneConnectionState
} from "../browser-pane-connection.js";
import { ChromePairingStore } from "./extension-pairing.js";
import {
  findExtensionProfiles,
  TRUSTED_EXTENSION_IDS,
  type ExtensionProfile
} from "./extension-profiles.js";
import { ExtensionRelay, redactRelaySecrets } from "./extension-relay.js";
import { holdTabGroupName } from "./extension-tab-group.js";

/** Tab group of the agent's tabs in the user's browser: its default title and Chrome's orange. */
export const TAB_GROUP = { title: "Mokun", color: "orange" } as const;

/**
 * How long a connect that needs no answer may take (a cold browser start): the
 * learned deadline of this machine, from these bounds until samples exist.
 */
const PAIRED_CONNECT_BOUNDS: DeadlineBounds = {
  priorMs: 15_000,
  floorMs: 5_000,
  ceilingMs: 60_000
};

/**
 * How long a call waits for the user to press Allow before it tells the model to ask them.
 * @provenance design
 */
const ASK_WAIT_MS = 20_000;

/**
 * How long a relay keeps waiting for the user to press Allow before it ends (their page is left behind).
 * @provenance design
 */
const PENDING_CEILING_MS = 5 * 60_000;

export type ExtensionPageOpener = (page: {
  url: string;
  profile: ExtensionProfile;
}) => Promise<void>;

/** Opens `url` in the profile's own browser; a running browser takes it into its open window. */
export const openInBrowserProfile: ExtensionPageOpener = async ({ url, profile }) => {
  if (!profile.executablePath) {
    throw new BrowserConnectError(
      `${profile.browserName} was not found at a standard location, so Mokun cannot open it. Ask the user to open ${profile.browserName} and the Mokun extension themselves.`,
      "unavailable"
    );
  }
  const executablePath = profile.executablePath;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      executablePath,
      [`--user-data-dir=${profile.userDataDir}`, `--profile-directory=${profile.profileDir}`, url],
      { windowsHide: true, detached: true, shell: false, stdio: "ignore", env: buildUserToolEnv() }
    );
    child.once("error", (error) =>
      reject(
        new Error(
          `Failed to start ${profile.browserName}: ${redactRelaySecrets(unknownErrorMessage(error))}`
        )
      )
    );
    child.once("spawn", () => {
      // The user's browser must not keep this process alive.
      child.unref();
      resolve();
    });
  });
};

export interface ChromeConnectorOptions {
  pairing?: ChromePairingStore;
  /** The profiles with the extension; defaults to a scan of this computer. */
  profiles?: () => Promise<ExtensionProfile[]>;
  open?: ExtensionPageOpener;
  /** The name the connect page shows for this client. */
  clientName?: string;
  /** What the tab group is called ("Mokun" when absent); numbered while another connection holds the name. */
  tabGroupTitle?: string;
  /** Test seam: how long a call waits for the extension, and how long a relay waits for the user's Allow. */
  waitMs?: { paired?: number; asking?: number; ceiling?: number };
}

interface Pending {
  relay: ExtensionRelay;
  profile: ExtensionProfile;
  tabGroup: string;
  startedAt: number;
}

export class ChromeConnector implements BrowserPaneConnection {
  private pending: Pending | null = null;
  /** The newest connection, kept after it ended: how it ended decides what comes next. */
  private latest: Pending | null = null;
  connects = 0;
  /** User messages the newest `browser` call could see: the same number is the same run. */
  private turn: number | undefined;
  /** The browsers the last scan found the extension in. */
  private installed: readonly string[] = [];
  /** The browser the model asked for by name. */
  private chosen: string | undefined;
  /** The turn the user pressed Disconnect in. */
  private stoppedTurn: number | undefined;

  constructor(private readonly options: ChromeConnectorOptions = {}) {}

  noteCall(): void {
    this.turn = currentObservedUserInput()?.texts.length;
  }

  get state(): BrowserPaneConnectionState {
    if (this.pending && !this.pending.relay.isStopped) return "awaiting_user";
    const relay = this.latest?.relay;
    if (!relay) return "not_connected";
    if (relay.isConnected) return "connected";
    return relay.isEndedByUser ? "disconnected_by_user" : "connection_ended";
  }

  get browser(): string | undefined {
    return (this.pending ?? this.latest)?.profile.browserName;
  }

  get tabGroup(): string | undefined {
    return (this.pending ?? this.latest)?.tabGroup;
  }

  get others(): readonly string[] {
    return this.installed.filter((name) => name !== this.browser);
  }

  async choose(name: string): Promise<{ refusal: string } | { moves: boolean }> {
    const profiles = await this.scan();
    const wanted = name.trim().toLowerCase();
    const match = profiles.find(
      ({ browser, browserName }) =>
        browserName.toLowerCase().includes(wanted) || wanted.split(/\s+/).includes(browser)
    );
    if (!match) {
      return {
        refusal: `No browser called "${name}" has the Mokun extension. It is in: ${this.installed.join(", ") || "none"}.`
      };
    }
    const moves = this.browser !== undefined && this.browser !== match.browserName;
    this.chosen = match.browserName;
    // A page that waits for Allow in the browser left behind must not connect any more.
    if (moves) this.dispose();
    return { moves };
  }

  private async scan(): Promise<ExtensionProfile[]> {
    const profiles = await (this.options.profiles ?? (() => findExtensionProfiles()))();
    this.installed = [...new Set(profiles.map((profile) => profile.browserName))];
    return profiles;
  }

  /** A relay whose extension is connected; its Playwright client is yet to come. */
  async connect(): Promise<{ relay: ExtensionRelay; profile: ExtensionProfile }> {
    const stoppedByUser = this.state === "disconnected_by_user";
    if (stoppedByUser && this.stoppedTurn !== undefined && this.stoppedTurn === this.turn) {
      throw new BrowserConnectError(
        `The user disconnected Mokun in ${this.browser}. Do not reconnect in this run: go on without their browser, or tell them you need it.`,
        "disconnected"
      );
    }
    const waiting = this.livePending();
    if (waiting) return this.finish(waiting, await this.waitFor(waiting, this.askingWait()));
    const profile = await this.chooseProfile();
    const pairing = this.options.pairing;
    // Without the token the extension asks, and the user picks the tabs anew.
    const token = stoppedByUser ? undefined : await pairing?.get(profile.id);
    const pending = await this.start(profile, token);
    if (!token) return this.finish(pending, await this.waitFor(pending, this.askingWait()));
    const key = opClass("chrome-extension", "connect");
    const deadline = this.options.waitMs?.paired ?? resolveDeadline(key, PAIRED_CONNECT_BOUNDS).ms;
    const startedAt = Date.now();
    const connected = await this.waitFor(pending, deadline);
    if (connected) recordDuration(key, Date.now() - startedAt, "ok");
    else recordDuration(key, deadline, "stalled");
    // A token the extension no longer knows makes its page ask the user instead; the token stays until a new pairing replaces it.
    return this.finish(pending, connected);
  }

  /** Drops the relay that waits for the user (the pane closed). */
  dispose(): void {
    this.pending?.relay.stop();
    this.pending = null;
  }

  private askingWait(): number {
    return this.options.waitMs?.asking ?? ASK_WAIT_MS;
  }

  /** The relay waiting for the user; one nobody answered within the ceiling ends, and the next call starts afresh. */
  private livePending(): Pending | null {
    const ceiling = this.options.waitMs?.ceiling ?? PENDING_CEILING_MS;
    if (this.pending && Date.now() - this.pending.startedAt > ceiling) this.dispose();
    if (this.pending?.relay.isStopped) this.pending = null;
    return this.pending;
  }

  private async chooseProfile(): Promise<ExtensionProfile> {
    const found = await this.scan();
    const named = found.filter((profile) => profile.browserName === this.chosen);
    const profiles = named.length > 0 ? named : found;
    const first = profiles[0];
    if (!first) {
      throw new BrowserConnectError(
        "The Mokun browser extension is not installed in any Chrome, Edge or Brave profile on this computer. Ask the user to install it in their browser, or use the browser pane instead.",
        "unavailable"
      );
    }
    const pairing = this.options.pairing;
    if (!pairing) return first;
    for (const profile of profiles) {
      if (await pairing.get(profile.id)) return profile;
    }
    return first;
  }

  private async start(profile: ExtensionProfile, token: string | undefined): Promise<Pending> {
    const group = holdTabGroupName(this.options.tabGroupTitle ?? TAB_GROUP.title);
    const pending: Pending = {
      relay: new ExtensionRelay({
        clientName: this.options.clientName ?? "Mokun",
        tabGroup: { ...TAB_GROUP, title: group.name },
        // The user's browser stays where it is: the agent's tabs open behind the one they are looking at.
        background: true,
        trustedExtensionIds: TRUSTED_EXTENSION_IDS.includes(profile.extensionId)
          ? TRUSTED_EXTENSION_IDS
          : [...TRUSTED_EXTENSION_IDS, profile.extensionId],
        onPaired: (paired) => {
          void this.options.pairing
            ?.set(profile.id, paired)
            .catch((error: unknown) =>
              noteSuppressedError("extension-connect.pairing-save", error, "best-effort")
            );
        },
        onStopped: () => {
          group.release();
          if (pending.relay.isEndedByUser) this.stoppedTurn = this.turn;
        }
      }),
      profile,
      tabGroup: group.name,
      startedAt: Date.now()
    };
    try {
      await pending.relay.start();
      await this.openPage(pending, token);
    } catch (error) {
      pending.relay.stop();
      throw error;
    }
    this.pending = pending;
    return pending;
  }

  private async openPage(pending: Pending, token: string | undefined): Promise<void> {
    const url = pending.relay.connectPageUrl(pending.profile.extensionId, token);
    await (this.options.open ?? openInBrowserProfile)({ url, profile: pending.profile });
  }

  /** True once the extension is connected; false when `ms` passed first. */
  private async waitFor(pending: Pending, ms: number): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        pending.relay.ready.then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), ms);
        })
      ]);
    } catch (error) {
      this.pending = null;
      throw new BrowserConnectError(
        `The Mokun extension in ${pending.profile.browserName} disconnected before it was ready (${redactRelaySecrets(unknownErrorMessage(error))}). Call the browser tool again to reconnect.`,
        "unavailable"
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private finish(
    pending: Pending,
    connected: boolean
  ): { relay: ExtensionRelay; profile: ExtensionProfile } {
    if (!connected) {
      throw new BrowserConnectError(
        `Mokun opened a page in ${pending.profile.browserName} asking the user to allow the connection. Ask them to press Allow there (ticking "connect without asking" skips this next time), then call the browser tool again.`,
        "awaiting-user"
      );
    }
    this.pending = null;
    this.latest = pending;
    this.stoppedTurn = undefined;
    this.connects += 1;
    return { relay: pending.relay, profile: pending.profile };
  }
}
