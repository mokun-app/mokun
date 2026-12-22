/**
 * Which model servers answer on this machine, for first-run onboarding and the
 * provider pickers. One owner for every client (`discoverLocalServers`).
 *
 * LM Studio and Ollama are always listed, running or not. Any other server is
 * listed only when it answers its `/models` listing — so a client never shows
 * a row for software the user does not have. Loopback only: nothing leaves the
 * machine, and a configured remote URL is never probed from here. A server whose
 * catalog provider holds an API key is probed with it (llama-server `--api-key`,
 * LM Studio auth): the key goes to that loopback URL only.
 *
 * Several servers default to the same port (llama.cpp, llamafile, MLX-LM and
 * LocalAI all use :8080). A URL is probed once and named from what the server
 * itself says (`owned_by` in its listing, llama.cpp's native `/props`); a
 * shared port without such evidence is a generic "Local server (:port)".
 */

import { opClass } from "../utils/learned-deadline.js";
import { failOpenBounds, withLearnedRequest } from "../utils/deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord, isRecord } from "../utils/unknown-record.js";
import type { AppSettings } from "../agent/theme.js";
import {
  customProviderWireId,
  listCustomProviderSlots
} from "../utils/global-provider-settings.js";
import { getProviderConnectionInfo } from "./provider-factory.js";
import { isLoopbackProviderUrl, providerServerRoot } from "./provider-url-utils.js";
import { trimTrailing } from "../utils/char-trim.js";

export type LocalServerStatus = "running" | "running-no-models" | "not-running";

export interface LocalServerInfo {
  kind: string;
  name: string;
  baseUrl: string;
  /** Listed even when it is not running. */
  always: boolean;
  status: LocalServerStatus;
  models: string[];
  /** Context length the listing reports for the first model (vLLM `max_model_len`). */
  contextTokens?: number;
  /** The runtime provider that already points at this URL (`lmstudio`, `ollama`, `llamacpp`, `custom:<id>`). */
  configuredProviderId?: string;
}

/** Fixed-port servers are named by their port; a shared port needs `evidence`. */
export interface KnownLocalServer {
  kind: string;
  name: string;
  baseUrl: string;
  always?: true;
  identify: "port" | "evidence";
  /** `owned_by` values (lower case) the server's own listing carries. */
  ownedBy?: readonly string[];
  /** The server answers llama.cpp's native `/props`. */
  props?: true;
  /** Catalog provider that serves this URL: its configured address and key are what the row probes. */
  provider?: { id: string };
}

/**
 * Default endpoints are each server's documented port. llamafile, MLX-LM and
 * LocalAI also default to :8080 but answer nothing that tells them from
 * llama-server, so they surface as the generic row of that port.
 */
export const KNOWN_LOCAL_SERVERS: readonly KnownLocalServer[] = [
  {
    kind: "lmstudio",
    name: "LM Studio",
    baseUrl: "http://localhost:1234/v1",
    always: true,
    identify: "port",
    provider: { id: "lmstudio" }
  },
  {
    kind: "ollama",
    name: "Ollama",
    baseUrl: "http://localhost:11434/v1",
    always: true,
    identify: "port",
    provider: { id: "ollama" }
  },
  { kind: "splash", name: "Splash", baseUrl: "http://127.0.0.1:1235/v1", identify: "port" },
  {
    kind: "llamacpp",
    name: "llama.cpp",
    baseUrl: "http://127.0.0.1:8080/v1",
    identify: "evidence",
    ownedBy: ["llamacpp"],
    props: true,
    provider: { id: "llamacpp" }
  },
  { kind: "vllm", name: "vLLM", baseUrl: "http://127.0.0.1:8000/v1", identify: "port" },
  { kind: "jan", name: "Jan", baseUrl: "http://127.0.0.1:1337/v1", identify: "port" },
  { kind: "koboldcpp", name: "KoboldCpp", baseUrl: "http://127.0.0.1:5001/v1", identify: "port" },
  {
    kind: "text-generation-webui",
    name: "text-generation-webui",
    baseUrl: "http://127.0.0.1:5000/v1",
    identify: "port"
  },
  { kind: "gpt4all", name: "GPT4All", baseUrl: "http://127.0.0.1:4891/v1", identify: "port" }
];

/**
 * Prior and floor of the learned `probe:local-server` deadline: one listing call to a loopback port.
 * @provenance prior
 */
const PROBE_PRIOR_MS = 1_500;

type FetchFn = typeof fetch;

export interface DiscoverLocalServersOptions {
  settings?: Partial<AppSettings> | undefined;
  table?: readonly KnownLocalServer[];
  fetchImpl?: FetchFn;
}

interface Listing {
  status: LocalServerStatus;
  models: string[];
  ownedBy: Set<string>;
  contextTokens?: number;
}

const NOT_RUNNING: Listing = { status: "not-running", models: [], ownedBy: new Set() };

interface ResolvedServer {
  entry: KnownLocalServer;
  baseUrl: string;
  /** The catalog provider's own URL setting is what this row probes. */
  providerPointsHere: boolean;
  /** The provider's API key; empty when it has none. */
  apiKey: string;
}

/** Same server whatever the spelling: host `localhost` = 127.0.0.1, no trailing slash. */
function urlKey(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname;
    return `${parsed.protocol}//${host}:${parsed.port}${trimTrailing(parsed.pathname, "/")}`;
  } catch (error) {
    noteSuppressedError("local-server-discovery.urlKey", error, "probe");
    return trimTrailing(url.trim(), "/").toLowerCase();
  }
}

function isProbeable(url: string): boolean {
  return /^https?:\/\//i.test(url) && isLoopbackProviderUrl(url);
}

function resolveServer(
  entry: KnownLocalServer,
  settings: DiscoverLocalServersOptions["settings"]
): ResolvedServer {
  const connection =
    entry.provider && settings
      ? getProviderConnectionInfo({ ...settings, provider: entry.provider.id } as AppSettings, {
          redact: false
        })
      : undefined;
  const configured = connection?.baseUrl.trim() ?? "";
  const apiKey = connection?.apiKey ?? "";
  if (!configured) {
    return { entry, baseUrl: entry.baseUrl, providerPointsHere: !!entry.provider, apiKey };
  }
  // A configured remote endpoint is never probed from here; the row stays on the local default.
  if (!isProbeable(configured)) {
    return { entry, baseUrl: entry.baseUrl, providerPointsHere: false, apiKey: "" };
  }
  return { entry, baseUrl: configured, providerPointsHere: true, apiKey };
}

async function getJson(fetchImpl: FetchFn, url: string, apiKey: string): Promise<unknown> {
  try {
    return await withLearnedRequest(
      opClass("probe", "local-server"),
      failOpenBounds(PROBE_PRIOR_MS),
      async (deadlineMs) => {
        const controller = new AbortController();
        const timer = setTimeout(
          () => controller.abort(new DOMException("The operation timed out.", "TimeoutError")),
          deadlineMs
        );
        timer.unref?.();
        try {
          const response = await fetchImpl(url, {
            redirect: "manual",
            signal: controller.signal,
            headers: {
              accept: "application/json",
              ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {})
            }
          });
          if (!response.ok) return undefined;
          return await response.json();
        } finally {
          clearTimeout(timer);
        }
      }
    );
  } catch (error) {
    noteSuppressedError("local-server-discovery.getJson", error, "probe");
    return undefined;
  }
}

/** `{data:[{id, owned_by?, max_model_len?}]}` — the listing every OpenAI-compatible server serves. */
function parseListing(body: unknown): Listing {
  const data = asRecord(body)?.data;
  if (!Array.isArray(data)) return NOT_RUNNING;
  const entries = data.filter(isRecord);
  const models = entries.flatMap((entry) =>
    typeof entry.id === "string" && entry.id ? [entry.id] : []
  );
  const ownedBy = new Set(
    entries.flatMap((entry) =>
      typeof entry.owned_by === "string" ? [entry.owned_by.trim().toLowerCase()] : []
    )
  );
  const context = entries
    .map((entry) => entry.max_model_len)
    .find((value): value is number => typeof value === "number" && value > 0);
  return {
    status: models.length > 0 ? "running" : "running-no-models",
    models,
    ownedBy,
    ...(context !== undefined ? { contextTokens: Math.floor(context) } : {})
  };
}

/** llama-server's native `/props` carries `default_generation_settings`. */
async function answersLlamaCppProps(
  fetchImpl: FetchFn,
  baseUrl: string,
  apiKey: string
): Promise<boolean> {
  const props = await getJson(fetchImpl, `${providerServerRoot(baseUrl)}/props`, apiKey);
  return isRecord(asRecord(props)?.default_generation_settings);
}

/**
 * What a server's own native API answers, by kind. A saved provider address is
 * a label, not proof: LM Studio and Ollama each serve an endpoint the other
 * does not.
 */
const NATIVE_SIGNATURES: Readonly<
  Record<string, { path: string; matches: (body: unknown) => boolean }>
> = {
  lmstudio: {
    path: "/api/v0/models",
    matches: (body) => {
      const data = asRecord(body)?.data;
      return (
        Array.isArray(data) &&
        data.some((row) => isRecord(row) && ("arch" in row || "state" in row || "type" in row))
      );
    }
  },
  ollama: {
    path: "/api/version",
    matches: (body) => typeof asRecord(body)?.version === "string"
  }
};

async function answersNativeAs(
  fetchImpl: FetchFn,
  baseUrl: string,
  apiKey: string,
  kind: string
): Promise<boolean> {
  const signature = NATIVE_SIGNATURES[kind];
  if (!signature) return false;
  return signature.matches(
    await getJson(fetchImpl, `${providerServerRoot(baseUrl)}${signature.path}`, apiKey)
  );
}

/**
 * A row whose provider was saved on another server's address stands on its own
 * default address instead: the saved URL answers as a different kind and not as
 * this one. A server that answers neither signature (a proxy) is trusted.
 */
async function ownedByOtherKind(
  server: ResolvedServer,
  fetchImpl: FetchFn
): Promise<ResolvedServer> {
  const { entry } = server;
  if (!server.providerPointsHere || !NATIVE_SIGNATURES[entry.kind]) return server;
  if (urlKey(server.baseUrl) === urlKey(entry.baseUrl) || !isProbeable(server.baseUrl)) {
    return server;
  }
  if (await answersNativeAs(fetchImpl, server.baseUrl, server.apiKey, entry.kind)) return server;
  for (const other of Object.keys(NATIVE_SIGNATURES)) {
    if (other === entry.kind) continue;
    if (await answersNativeAs(fetchImpl, server.baseUrl, server.apiKey, other)) {
      return { entry, baseUrl: entry.baseUrl, providerPointsHere: false, apiKey: "" };
    }
  }
  return server;
}

async function identify(
  candidates: readonly KnownLocalServer[],
  listing: Listing,
  baseUrl: string,
  fetchImpl: FetchFn,
  apiKey: string
): Promise<KnownLocalServer | undefined> {
  const byOwner = candidates.find((candidate) =>
    candidate.ownedBy?.some((owner) => listing.ownedBy.has(owner))
  );
  if (byOwner) return byOwner;
  for (const candidate of candidates) {
    if (candidate.props && (await answersLlamaCppProps(fetchImpl, baseUrl, apiKey)))
      return candidate;
  }
  const byPort = candidates.filter((candidate) => candidate.identify === "port");
  return byPort.length === 1 ? byPort[0] : undefined;
}

function genericName(baseUrl: string): string {
  try {
    const port = new URL(baseUrl).port;
    return port ? `Local server (:${port})` : "Local server";
  } catch (error) {
    noteSuppressedError("local-server-discovery.genericName", error, "probe");
    return "Local server";
  }
}

function customProviderFor(
  settings: DiscoverLocalServersOptions["settings"],
  key: string
): string | undefined {
  if (!settings) return undefined;
  const slot = listCustomProviderSlots(settings).find((item) => urlKey(item.baseUrl) === key);
  return slot ? customProviderWireId(slot.id) : undefined;
}

/**
 * Probe every distinct known URL once, in parallel, and return the rows a
 * client shows: `always` servers regardless, every other one only when found.
 */
export async function discoverLocalServers(
  options: DiscoverLocalServersOptions = {}
): Promise<LocalServerInfo[]> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const { settings } = options;
  const resolved = await Promise.all(
    (options.table ?? KNOWN_LOCAL_SERVERS).map((entry) =>
      ownedByOtherKind(resolveServer(entry, settings), fetchImpl)
    )
  );

  const groups = new Map<string, ResolvedServer[]>();
  for (const server of resolved) {
    const key = urlKey(server.baseUrl);
    groups.set(key, [...(groups.get(key) ?? []), server]);
  }

  const rows = await Promise.all(
    [...groups].map(async ([key, members]): Promise<LocalServerInfo[]> => {
      const baseUrl = members[0]!.baseUrl;
      const apiKey =
        members.find((member) => member.providerPointsHere && member.apiKey)?.apiKey ?? "";
      const listing = isProbeable(baseUrl)
        ? parseListing(await getJson(fetchImpl, `${trimTrailing(baseUrl, "/")}/models`, apiKey))
        : NOT_RUNNING;
      const custom = customProviderFor(settings, key);
      const shared = {
        status: listing.status,
        models: listing.models,
        ...(listing.contextTokens !== undefined ? { contextTokens: listing.contextTokens } : {})
      };
      const always = members.filter((member) => member.entry.always);
      if (always.length > 0) {
        return always.map(({ entry, baseUrl: url, providerPointsHere }) => {
          const providerId = providerPointsHere ? entry.provider?.id : custom;
          return {
            kind: entry.kind,
            name: entry.name,
            baseUrl: url,
            always: true,
            ...shared,
            ...(providerId ? { configuredProviderId: providerId } : {})
          };
        });
      }
      if (listing.status === "not-running") return [];
      const entry = await identify(
        members.map((member) => member.entry),
        listing,
        baseUrl,
        fetchImpl,
        apiKey
      );
      const providerPointsHere = members.find(
        (member) => member.entry === entry
      )?.providerPointsHere;
      const providerId = providerPointsHere ? entry?.provider?.id : custom;
      return [
        {
          kind: entry?.kind ?? "openai-compatible",
          name: entry?.name ?? genericName(baseUrl),
          baseUrl,
          always: false,
          ...shared,
          ...(providerId ? { configuredProviderId: providerId } : {})
        }
      ];
    })
  );
  return rows.flat();
}
