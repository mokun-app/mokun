import { getRegistryCache, setRegistryCache } from "./registry-cache.js";
import type { RegistrySearchResult, RegistrySkillDetail, RegistrySkillSummary } from "./types.js";
import { failOpenBounds, withLearnedRequest } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { truncate } from "../../utils/text-utils.js";

const SMITHERY_API_BASE = "https://api.smithery.ai";
/**
 * Deadline a Smithery registry request starts with, until the machine's own durations replace it.
 * @provenance prior
 */
const SMITHERY_REQUEST_PRIOR_MS = 20_000;
const SEARCH_CACHE_TTL_MS = 60_000;
const DETAIL_CACHE_TTL_MS = 5 * 60_000;

export class RegistryAuthRequiredError extends Error {
  constructor(message = "Smithery API requires authentication") {
    super(message);
    this.name = "RegistryAuthRequiredError";
  }
}

interface SmitherySkillRecord {
  id: string;
  namespace: string;
  slug: string;
  displayName: string;
  description: string;
  prompt?: string | null;
  qualityScore?: number | null;
  externalStars?: number | null;
  externalForks?: number | null;
  totalActivations?: number | null;
  uniqueUsers?: number | null;
  categories?: string[] | null;
  servers?: string[] | null;
  gitUrl?: string | null;
  verified?: boolean;
  listed?: boolean;
  createdAt?: string;
  qualifiedName?: string;
}

interface SmitheryListResponse {
  skills: SmitherySkillRecord[];
  pagination: RegistrySearchResult["pagination"];
}

/** Anthropic's own skills are not installable through the registry browse. */
const HIDDEN_PUBLISHER = "anthropics";

function githubOwner(gitUrl: string): string | null {
  try {
    const url = new URL(gitUrl);
    if (url.hostname.toLowerCase() !== "github.com") return null;
    return url.pathname.split("/").find(Boolean)?.toLowerCase() ?? null;
  } catch (error) {
    noteSuppressedError("smithery-client.githubOwner", error, "probe");
    return null;
  }
}

/** Published by Anthropic: the Smithery namespace or the source repository owner. */
function isHiddenRegistryPublisher(record: { namespace: string; gitUrl?: string | null }): boolean {
  if (record.namespace.trim().toLowerCase() === HIDDEN_PUBLISHER) return true;
  return record.gitUrl ? githubOwner(record.gitUrl) === HIDDEN_PUBLISHER : false;
}

function smitheryWebUrl(namespace: string, slug: string): string {
  return `https://smithery.ai/skills/${encodeURIComponent(namespace)}/${encodeURIComponent(slug)}`;
}

function toSummary(record: SmitherySkillRecord): RegistrySkillSummary {
  const namespace = record.namespace;
  const slug = record.slug;
  return {
    provider: "smithery",
    id: record.id,
    namespace,
    slug,
    qualifiedName: record.qualifiedName ?? `${namespace}/${slug}`,
    displayName: record.displayName,
    description: record.description,
    categories: record.categories ?? [],
    servers: record.servers ?? [],
    gitUrl: record.gitUrl ?? null,
    verified: record.verified === true,
    externalStars: record.externalStars ?? null,
    totalActivations: record.totalActivations ?? null,
    qualityScore: record.qualityScore ?? null,
    webUrl: smitheryWebUrl(namespace, slug)
  };
}

function toDetail(record: SmitherySkillRecord): RegistrySkillDetail {
  return {
    ...toSummary(record),
    prompt: record.prompt ?? null,
    uniqueUsers: record.uniqueUsers ?? null,
    createdAt: record.createdAt ?? new Date(0).toISOString()
  };
}

async function smitheryFetch(path: string, apiKey?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const response = await withLearnedRequest(
    opClass("registry", "smithery"),
    failOpenBounds(SMITHERY_REQUEST_PRIOR_MS),
    (deadlineMs) =>
      fetch(`${SMITHERY_API_BASE}${path}`, { headers, signal: AbortSignal.timeout(deadlineMs) })
  );
  if (response.status === 401 || response.status === 403) {
    throw new RegistryAuthRequiredError();
  }
  return response;
}

export async function searchSmitherySkills(options: {
  query?: string;
  category?: string;
  page?: number;
  pageSize?: number;
  apiKey?: string;
}): Promise<RegistrySearchResult> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 20));
  const query = options.query?.trim() ?? "";
  const category = options.category?.trim() ?? "";
  const cacheKey = `smithery:search:${query}:${category}:${page}:${pageSize}`;
  const cached = getRegistryCache<RegistrySearchResult>(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize)
  });
  if (query) params.set("q", query);
  if (category) params.set("category", category);

  const response = await smitheryFetch(`/skills?${params.toString()}`, options.apiKey);
  if (!response.ok) {
    const body = await response.text().catch((error: unknown) => {
      noteSuppressedError("smithery-client.searchSmitherySkills", error, "probe");
      return "";
    });
    throw new Error(
      `Smithery search failed (${response.status})${body ? `: ${truncate(body, 200, "")}` : ""}`
    );
  }

  const payload = (await response.json()) as SmitheryListResponse;
  const records = payload.skills ?? [];
  const visible = records.filter((record) => !isHiddenRegistryPublisher(record));
  const pagination = payload.pagination ?? {
    currentPage: page,
    pageSize,
    totalPages: 1,
    totalCount: records.length
  };
  const result: RegistrySearchResult = {
    skills: visible.map(toSummary),
    pagination: {
      ...pagination,
      totalCount: Math.max(0, pagination.totalCount - (records.length - visible.length))
    }
  };
  setRegistryCache(cacheKey, result, SEARCH_CACHE_TTL_MS);
  return result;
}

export async function getSmitherySkill(options: {
  namespace: string;
  slug: string;
  apiKey?: string;
}): Promise<RegistrySkillDetail> {
  const namespace = options.namespace.trim();
  const slug = options.slug.trim();
  if (!namespace || !slug) {
    throw new Error("namespace and slug are required");
  }

  const cacheKey = `smithery:detail:${namespace}/${slug}`;
  const cached = getRegistryCache<RegistrySkillDetail>(cacheKey);
  if (cached) return cached;

  const response = await smitheryFetch(
    `/skills/${encodeURIComponent(namespace)}/${encodeURIComponent(slug)}`,
    options.apiKey
  );
  if (response.status === 404) {
    throw new Error(`Skill not found: ${namespace}/${slug}`);
  }
  if (!response.ok) {
    const body = await response.text().catch((error: unknown) => {
      noteSuppressedError("smithery-client.getSmitherySkill", error, "probe");
      return "";
    });
    throw new Error(
      `Smithery skill lookup failed (${response.status})${body ? `: ${truncate(body, 200, "")}` : ""}`
    );
  }

  const payload = (await response.json()) as SmitherySkillRecord;
  if (isHiddenRegistryPublisher(payload)) {
    throw new Error(`Skill not found: ${namespace}/${slug}`);
  }
  const detail = toDetail(payload);
  setRegistryCache(cacheKey, detail, DETAIL_CACHE_TTL_MS);
  return detail;
}
