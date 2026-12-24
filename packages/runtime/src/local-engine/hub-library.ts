/**
 * The model library on Hugging Face: finding repositories with GGUF files and
 * reading what one of them holds. A repository's files are asked for only when
 * it is opened; the hub allows an address 500 questions in five minutes.
 */

import { asNonEmptyString, asRecord, isRecord } from "../utils/unknown-record.js";
import type { GgufFile } from "./gguf-files.js";
import { onlyPacks } from "./hub-names.js";

export const HUB_ORIGIN = "https://huggingface.co";
/** @provenance design */
const RESULTS = 40;
/** A listing is some hundred kilobytes; past this the hub does not answer.
 * @provenance cap */
export const HUB_ANSWER_TIMEOUT_MS = 20_000;
/** Pages of 1000 files; a model repository has fewer than two.
 * @provenance cap */
const MAX_TREE_PAGES = 10;

/** A smaller count is that of a side file.
 * @provenance design */
const LEAST_WEIGHTS = 100e6;

export type HubFetch = (url: string, init?: RequestInit) => Promise<Response>;

/** A repository as a search shows it. */
export interface HubModel {
  repo: string;
  /** The model these files are a version of; the repository itself when it names none. */
  baseModel: string;
  downloads: number;
  likes: number;
  /** The maker wants to be asked first, on the website. */
  gated: boolean;
  images: boolean;
  license?: string;
  createdAt?: string;
  updatedAt?: string;
  /** Number of weights the hub counted; some repositories have a side file counted instead. */
  weights?: number;
  /** What the hub read from one of the files. */
  architecture?: string;
  contextTokens?: number;
  chatTemplate?: string;
}

export interface HubRepository {
  repo: string;
  /** Files are fetched at this commit, so all of them belong together. */
  commit: string;
  gated: boolean;
  files: GgufFile[];
}

/** What a pasted text names: `owner/repo`, `owner/repo:version` or a link to the hub. */
export interface HubReference {
  repo: string;
  version?: string;
}

export class HubError extends Error {
  constructor(
    readonly code: "not-found" | "gated" | "busy" | "unreachable",
    message: string
  ) {
    super(message);
    this.name = "HubError";
  }
}

const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const isHubRepo = (text: string) => REPO.test(text) && !text.includes("..");

export function parseHubReference(text: string): HubReference | null {
  const plain = text.trim().replace(/^(?:https?:\/\/)?(?:huggingface\.co|hf\.co)\//, "");
  const [name = "", version] = plain.split(":", 2);
  const repo = name.split(/[/?#]/, 2).join("/");
  if (!isHubRepo(repo) || (name !== repo && plain === text.trim())) return null;
  return { repo, ...(version ? { version } : {}) };
}

async function ask(fetchImpl: HubFetch, url: string, signal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(HUB_ANSWER_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
  } catch (error) {
    signal?.throwIfAborted();
    throw new HubError("unreachable", `Hugging Face did not answer: ${String(error)}`);
  }
  if (response.ok) return response;
  await response.body?.cancel();
  throw hubErrorOf(response.status);
}

export function hubErrorOf(status: number): HubError {
  const message = `Hugging Face answered ${status}`;
  // The hub answers 401 for a repository that does not exist, to not reveal private ones.
  if (status === 404 || status === 401) return new HubError("not-found", message);
  if (status === 403) return new HubError("gated", message);
  return new HubError(status === 429 ? "busy" : "unreachable", message);
}

function hubModel(entry: unknown): HubModel[] {
  const record = asRecord(entry);
  const repo = asNonEmptyString(record?.id);
  if (!record || !repo || !isHubRepo(repo)) return [];
  const tags = (Array.isArray(record.tags) ? record.tags : []).filter(
    (tag): tag is string => typeof tag === "string"
  );
  const bases = asRecord(record.baseModels)?.models;
  const base = Array.isArray(bases) ? asNonEmptyString(asRecord(bases[0])?.id) : undefined;
  const license = tags.find((tag) => tag.startsWith("license:"))?.slice("license:".length);
  const task = asNonEmptyString(record.pipeline_tag);
  const createdAt = asNonEmptyString(record.createdAt);
  const updatedAt = asNonEmptyString(record.lastModified);
  const gguf = asRecord(record.gguf);
  const weights = gguf?.total;
  const contextTokens = gguf?.context_length;
  const architecture = asNonEmptyString(gguf?.architecture);
  const chatTemplate = asNonEmptyString(gguf?.chat_template);
  return [
    {
      repo,
      baseModel: base ?? repo,
      downloads: Number(record.downloads) || 0,
      likes: Number(record.likes) || 0,
      gated: record.gated !== false && record.gated !== undefined,
      images: task === "image-text-to-text" || task === "any-to-any",
      ...(license ? { license } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
      ...(typeof weights === "number" && weights >= LEAST_WEIGHTS ? { weights } : {}),
      ...(architecture ? { architecture } : {}),
      ...(typeof contextTokens === "number" && contextTokens > 0 ? { contextTokens } : {}),
      ...(chatTemplate ? { chatTemplate } : {})
    }
  ];
}

/** Repositories with GGUF files, most used first; without words, what is popular now. */
export async function searchHub(
  words: string,
  options: { fetch?: HubFetch; signal?: AbortSignal } = {}
): Promise<HubModel[]> {
  const query = new URLSearchParams({ filter: "gguf", limit: String(RESULTS) });
  const text = parseHubReference(words)?.repo ?? words.trim();
  if (text) query.set("search", text);
  query.set("sort", text ? "downloads" : "trendingScore");
  return listModels(query, options);
}

async function listModels(
  query: URLSearchParams,
  options: { fetch?: HubFetch; signal?: AbortSignal }
): Promise<HubModel[]> {
  for (const field of [
    "baseModels",
    "createdAt",
    "downloads",
    "gated",
    "gguf",
    "lastModified",
    "likes",
    "pipeline_tag",
    "tags"
  ]) {
    query.append("expand[]", field);
  }
  const url = `${HUB_ORIGIN}/api/models?${query.toString()}`;
  const body: unknown = await (await ask(options.fetch ?? fetch, url, options.signal)).json();
  return Array.isArray(body) ? body.flatMap(hubModel) : [];
}

/** The open repositories that hold this very model as GGUF files, most used first. */
export async function ggufRepositoriesOf(
  baseModel: string,
  options: { fetch?: HubFetch; signal?: AbortSignal } = {}
): Promise<HubModel[]> {
  const query = new URLSearchParams({ sort: "downloads", limit: String(RESULTS) });
  query.set("filter", `gguf,base_model:quantized:${baseModel}`);
  const models = await listModels(query, options);
  return models.filter(({ repo, gated }) => !gated && onlyPacks(repo, baseModel));
}

export async function ggufRepositoryOf(
  ...asked: Parameters<typeof ggufRepositoriesOf>
): Promise<HubModel | undefined> {
  return (await ggufRepositoriesOf(...asked))[0];
}

/** `{type, path, size, lfs: {oid}}`: large files carry their SHA-256. */
function treeFile(entry: unknown): GgufFile[] {
  if (!isRecord(entry) || entry.type !== "file") return [];
  const file = asNonEmptyString(entry.path);
  if (!file?.toLowerCase().endsWith(".gguf") || typeof entry.size !== "number") return [];
  const sha256 = asNonEmptyString(asRecord(entry.lfs)?.oid);
  return [{ path: file, size: entry.size, ...(sha256 ? { sha256 } : {}) }];
}

export async function hubRepository(
  repo: string,
  options: { fetch?: HubFetch; signal?: AbortSignal } = {}
): Promise<HubRepository> {
  if (!isHubRepo(repo)) throw new HubError("not-found", "Not the name of a repository");
  const fetchImpl = options.fetch ?? fetch;
  const about = `${HUB_ORIGIN}/api/models/${repo}?expand[]=sha&expand[]=gated`;
  const record = asRecord(await (await ask(fetchImpl, about, options.signal)).json());
  const commit = asNonEmptyString(record?.sha);
  if (!commit) throw new HubError("not-found", "The repository has no files");
  const files: GgufFile[] = [];
  let next: string | undefined = `${HUB_ORIGIN}/api/models/${repo}/tree/${commit}?recursive=true`;
  for (let page = 0; next && page < MAX_TREE_PAGES; page += 1) {
    const response = await ask(fetchImpl, next, options.signal);
    const body: unknown = await response.json();
    if (Array.isArray(body)) files.push(...body.flatMap(treeFile));
    const link = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get("link") ?? "")?.[1];
    next = link?.startsWith(`${HUB_ORIGIN}/`) ? link : undefined;
  }
  return { repo, commit, gated: record?.gated !== false && record?.gated !== undefined, files };
}

/** Whether these requests may fetch the repository's files: a publisher can ask to be asked first. */
export async function hubOpens(
  repo: string,
  options: { fetch?: HubFetch; signal?: AbortSignal } = {}
): Promise<boolean> {
  const url = `${HUB_ORIGIN}/api/models/${repo}/auth-check`;
  try {
    await (await ask(options.fetch ?? fetch, url, options.signal)).body?.cancel();
    return true;
  } catch (error) {
    if (error instanceof HubError && ["gated", "not-found"].includes(error.code)) return false;
    throw error;
  }
}

export function hubFileUrl(repo: string, commit: string, file: string): string {
  const path = file.split("/").map(encodeURIComponent).join("/");
  return `${HUB_ORIGIN}/${repo}/resolve/${commit}/${path}`;
}
