import { getRegistryCache, setRegistryCache } from "./registry-cache.js";
import type {
  RegistrySearchResult,
  RegistrySkillAudit,
  RegistrySkillDetail,
  RegistrySkillSummary
} from "./types.js";
import { parseFrontmatterDocument } from "../frontmatter-parser.js";
import { failOpenBounds, withLearnedRequest } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { graphemeClusters } from "../../utils/text-segmentation.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * The skills.sh directory, through the endpoints its open-source `skills` CLI
 * calls without credentials: search, the all-time leaderboard, the skill
 * snapshot and the security audits. Its documented `/api/v1` catalog needs a
 * Vercel deployment token a desktop app cannot hold.
 */
const SKILLS_SH_BASE = "https://skills.sh";
/**
 * Deadline a skills.sh request starts with, until the machine's own durations replace it.
 * @provenance prior
 */
const SKILLS_SH_REQUEST_PRIOR_MS = 20_000;
/** @provenance design — a repeated search while typing reuses the answer for a minute. */
const SEARCH_CACHE_TTL_MS = 60_000;
/** @provenance design — a reopened detail sheet reuses its audits for five minutes. */
const DETAIL_CACHE_TTL_MS = 5 * 60_000;
/** @provenance cap — results of one search; skills.sh answers at most 200. */
const SEARCH_LIMIT = 100;
/** @provenance external — skills.sh refuses a search query shorter than two characters. */
const MIN_QUERY_LENGTH = 2;

interface SkillsShRecord {
  id?: string;
  source?: string;
  skillId?: string;
  name?: string;
  installs?: number;
}

interface SkillsShLeaderboardResponse {
  skills?: SkillsShRecord[];
  total?: number;
  hasMore?: boolean;
}

/** Anthropic's own skills are not installable through the registry browse. */
const HIDDEN_PUBLISHER = "anthropics";

const GITHUB_SOURCE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.\.?$)[A-Za-z0-9._-]+$/;

/** The GitHub repository of a source, or null for a source that is not `owner/repo`. */
export function registrySourceGitUrl(source: string): string | null {
  return GITHUB_SOURCE.test(source) ? `https://github.com/${source}` : null;
}

function isHiddenRegistrySource(source: string): boolean {
  return source.split("/")[0]?.trim().toLowerCase() === HIDDEN_PUBLISHER;
}

function pathSegments(...parts: string[]): string[] {
  return parts.flatMap((part) => part.split("/"));
}

/** A source and slug name skills.sh paths only when no segment is empty, `.` or `..`. */
function isRegistryPath(...parts: string[]): boolean {
  return pathSegments(...parts).every((segment) => segment !== "" && !/^\.\.?$/.test(segment));
}

function encodedPath(...parts: string[]): string {
  if (!isRegistryPath(...parts)) throw new Error(`Not a registry skill: ${parts.join("/")}`);
  return pathSegments(...parts)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function toSummary(record: SkillsShRecord): RegistrySkillSummary | null {
  const source = record.source?.trim() ?? "";
  const slug = record.skillId?.trim() ?? "";
  if (!isRegistryPath(source, slug) || isHiddenRegistrySource(source)) return null;
  return {
    provider: "skills.sh",
    id: record.id?.trim() || `${source}/${slug}`,
    namespace: source,
    slug,
    displayName: record.name?.trim() || slug,
    installs: typeof record.installs === "number" ? record.installs : null,
    gitUrl: registrySourceGitUrl(source),
    webUrl: `${SKILLS_SH_BASE}/${encodedPath(source, slug)}`
  };
}

async function skillsShFetch(path: string): Promise<Response> {
  return withLearnedRequest(
    opClass("registry", "skills.sh"),
    failOpenBounds(SKILLS_SH_REQUEST_PRIOR_MS),
    (deadlineMs) =>
      fetch(`${SKILLS_SH_BASE}${path}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(deadlineMs)
      })
  );
}

async function readJsonOrThrow<T>(response: Response, site: string): Promise<T> {
  if (!response.ok) {
    const body = await response.text().catch((error: unknown) => {
      noteSuppressedError(site, error, "probe");
      return "";
    });
    throw new Error(
      `skills.sh request failed (${response.status})${body ? `: ${truncate(body, 200, "")}` : ""}`
    );
  }
  return (await response.json()) as T;
}

function summariesOf(records: readonly SkillsShRecord[] | undefined): {
  skills: RegistrySkillSummary[];
} {
  return { skills: (records ?? []).map(toSummary).filter((entry) => entry !== null) };
}

async function searchByQuery(query: string): Promise<RegistrySearchResult> {
  const params = new URLSearchParams({ q: query, limit: String(SEARCH_LIMIT) });
  const payload = await readJsonOrThrow<{ skills?: SkillsShRecord[] }>(
    await skillsShFetch(`/api/search?${params.toString()}`),
    "skills-sh-client.searchByQuery"
  );
  const { skills } = summariesOf(payload.skills);
  return {
    skills,
    pagination: {
      currentPage: 1,
      pageSize: skills.length,
      totalPages: 1,
      totalCount: skills.length
    }
  };
}

/** The all-time leaderboard, one 1-based page; skills.sh counts its pages from 0. */
async function leaderboardPage(page: number): Promise<RegistrySearchResult> {
  const payload = await readJsonOrThrow<SkillsShLeaderboardResponse>(
    await skillsShFetch(`/api/skills/all-time/${page - 1}`),
    "skills-sh-client.leaderboardPage"
  );
  const records = payload.skills ?? [];
  const { skills } = summariesOf(records);
  const pageSize = Math.max(1, records.length);
  const total = typeof payload.total === "number" ? payload.total : records.length;
  const onePage = payload.hasMore !== true && page === 1;
  return {
    skills,
    pagination: {
      currentPage: page,
      pageSize,
      totalPages: payload.hasMore === true ? Math.max(page + 1, Math.ceil(total / pageSize)) : page,
      // Hidden skills are known per page only, so the count across pages stays skills.sh's own.
      totalCount: onePage ? skills.length : total
    }
  };
}

/** A query of at least two characters searches; a shorter one shows the most installed skills. */
export async function searchRegistrySkills(options: {
  query?: string;
  page?: number;
}): Promise<RegistrySearchResult> {
  const query = options.query?.trim() ?? "";
  const searches = graphemeClusters(query).length >= MIN_QUERY_LENGTH;
  const page = searches ? 1 : Math.max(1, Math.floor(options.page ?? 1));
  const cacheKey = searches ? `skills.sh:search:${query}` : `skills.sh:top:${page}`;
  const cached = getRegistryCache<RegistrySearchResult>(cacheKey);
  if (cached) return cached;
  const result = searches ? await searchByQuery(query) : await leaderboardPage(page);
  setRegistryCache(cacheKey, result, SEARCH_CACHE_TTL_MS);
  return result;
}

interface SnapshotFile {
  path?: string;
  contents?: string;
}

/** The `description` of the SKILL.md in the skills.sh snapshot; null without one. */
async function snapshotDescription(source: string, slug: string): Promise<string | null> {
  if (!registrySourceGitUrl(source)) return null;
  const response = await skillsShFetch(`/api/download/${encodedPath(source, slug)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`skills.sh snapshot failed (${response.status})`);
  const payload = (await response.json()) as { files?: SnapshotFile[] };
  const skillMd = payload.files?.find((file) => file.path?.toLowerCase() === "skill.md");
  if (typeof skillMd?.contents !== "string") return null;
  const description = parseFrontmatterDocument(skillMd.contents).data["description"];
  return typeof description === "string" && description.trim() ? description.trim() : null;
}

const AUDIT_STATUSES = new Set<RegistrySkillAudit["status"]>(["pass", "warn", "fail"]);

function toAudit(value: unknown): RegistrySkillAudit | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const status = typeof record.status === "string" ? record.status.toLowerCase() : "";
  if (typeof record.provider !== "string" || !AUDIT_STATUSES.has(status as never)) return null;
  return {
    provider: record.provider,
    status: status as RegistrySkillAudit["status"],
    summary: typeof record.summary === "string" ? record.summary : ""
  };
}

/** The scanners' verdicts skills.sh holds for a skill; empty when it has none. */
export async function fetchRegistryAudits(
  source: string,
  slug: string
): Promise<RegistrySkillAudit[]> {
  const response = await skillsShFetch(`/api/v1/skills/audit/${encodedPath(source, slug)}`);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`skills.sh audits failed (${response.status})`);
  const payload = (await response.json()) as { audits?: unknown[] };
  return (payload.audits ?? []).map(toAudit).filter((entry) => entry !== null);
}

/** The work's value, or the fallback marked `failed` so a transient failure is never cached. */
async function probe<T>(
  site: string,
  fallback: T,
  work: () => Promise<T>
): Promise<{ value: T; failed: boolean }> {
  try {
    return { value: await work(), failed: false };
  } catch (error) {
    noteSuppressedError(site, error, "probe");
    return { value: fallback, failed: true };
  }
}

/** The description and the audits of one skill; either may be missing, the sheet shows the rest. */
export async function getRegistrySkillDetail(options: {
  namespace: string;
  slug: string;
}): Promise<RegistrySkillDetail> {
  const namespace = options.namespace.trim();
  const slug = options.slug.trim();
  if (!namespace || !slug) throw new Error("namespace and slug are required");
  if (!isRegistryPath(namespace, slug)) throw new Error(`Skill not found: ${namespace}/${slug}`);
  if (isHiddenRegistrySource(namespace)) throw new Error(`Skill not found: ${namespace}/${slug}`);

  const cacheKey = `skills.sh:detail:${namespace}/${slug}`;
  const cached = getRegistryCache<RegistrySkillDetail>(cacheKey);
  if (cached) return cached;
  const [description, audits] = await Promise.all([
    probe("skills-sh-client.snapshotDescription", null, () => snapshotDescription(namespace, slug)),
    probe("skills-sh-client.fetchRegistryAudits", [], () => fetchRegistryAudits(namespace, slug))
  ]);
  const detail: RegistrySkillDetail = {
    namespace,
    slug,
    description: description.value,
    audits: audits.value
  };
  if (!description.failed && !audits.failed) {
    setRegistryCache(cacheKey, detail, DETAIL_CACHE_TTL_MS);
  }
  return detail;
}

/** The repository an install clones; refuses a source the registry browse hides or cannot clone. */
export function installableRegistryGitUrl(source: string, slug: string): string {
  if (isHiddenRegistrySource(source)) throw new Error(`Skill not found: ${source}/${slug}`);
  const gitUrl = registrySourceGitUrl(source);
  if (!gitUrl) {
    throw new Error(
      "This skill has no public source repository and cannot be installed automatically."
    );
  }
  return gitUrl;
}
