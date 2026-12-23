/**
 * Checks that keep the bundle's accepted-advisory baseline and bundled Node
 * honest over time: an accepted advisory stays accepted only while upstream
 * has no fix, the pinned Node must carry every security release of its major
 * line, and the pinned llama.cpp engine every published security fix.
 */
import { execFileSync } from "node:child_process";

/**
 * Baseline entries that no longer hold: the package has no advisory in the
 * live audit any more, or a release outside an advisory's vulnerable range
 * is published (then the fix is an update or override, not an acceptance).
 * Chain entries (advisory only via another package) follow their root entry.
 *
 * @param {any} auditJson npm audit v2 report of the bundle tree
 * @param {Record<string, string>} baselinePackages
 * @param {(name: string, range: string) => boolean} latestIsAffected
 * @returns {string[]}
 */
export function staleBaselineEntries(auditJson, baselinePackages, latestIsAffected) {
  const vulnerabilities = auditJson?.vulnerabilities ?? {};
  /** @type {string[]} */
  const errors = [];
  for (const name of Object.keys(baselinePackages)) {
    const vulnerability = vulnerabilities[name];
    if (!vulnerability) {
      errors.push(`audit baseline entry ${name} matches no advisory any more — remove it`);
      continue;
    }
    const advisories = (vulnerability.via ?? []).filter(
      (item) => item && typeof item === "object" && typeof item.range === "string"
    );
    for (const advisory of advisories) {
      if (!latestIsAffected(name, advisory.range)) {
        errors.push(
          `audit baseline entry ${name} is stale: a release outside ${advisory.range} is published (${advisory.title ?? advisory.url}) — update or override it`
        );
      }
    }
  }
  return errors;
}

const BLOCKING_SEVERITIES = new Set(["high", "critical"]);

/**
 * High / critical advisories of an npm audit v2 report the baseline does not
 * accept: an entry accepts its package, and a package flagged only through
 * accepted packages (`via` names) follows them. Throws when npm answered
 * without a report: with the registry down it prints an error object, which
 * must not read as "no advisories".
 *
 * @param {any} auditJson npm audit v2 report
 * @param {Record<string, string>} baselinePackages
 * @returns {string[]}
 */
export function unacceptedAdvisories(auditJson, baselinePackages) {
  const vulnerabilities = auditJson?.vulnerabilities;
  if (!vulnerabilities || typeof vulnerabilities !== "object") {
    throw new Error(
      `npm audit returned no report: ${auditJson?.message ?? auditJson?.error?.summary ?? "unknown answer"}`
    );
  }
  /** @type {string[]} */
  const lines = [];
  for (const [name, vulnerability] of Object.entries(vulnerabilities)) {
    if (!BLOCKING_SEVERITIES.has(vulnerability?.severity)) continue;
    if (baselinePackages[name] != null) continue;
    const via = Array.isArray(vulnerability.via) ? vulnerability.via : [];
    const onlyThroughAccepted =
      via.length > 0 &&
      via.every((item) => typeof item === "string" && baselinePackages[item] != null);
    if (onlyThroughAccepted) continue;
    const advisory = via.find((item) => item && typeof item === "object");
    lines.push(
      `${name}: ${vulnerability.severity} (${advisory?.title ?? advisory?.url ?? "via " + via.join(", ")})`
    );
  }
  return lines;
}

/** Whether the newest published version of `name` still falls inside `range`. */
export function npmLatestIsAffected(name, range) {
  const view = (spec) =>
    JSON.parse(
      execFileSync("npm", ["view", spec, "version", "--json"], { encoding: "utf8" }) || "null"
    );
  const latest = view(name);
  const affected = view(`${name}@${range}`);
  return (Array.isArray(affected) ? affected : [affected]).includes(latest);
}

function compareVersions(left, right) {
  const parse = (version) => version.replace(/^v/, "").split(".").map(Number);
  const [a, b] = [parse(left), parse(right)];
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return (a[i] ?? 0) - (b[i] ?? 0);
  }
  return 0;
}

/**
 * Security releases of the pinned Node's major line newer than the pin.
 *
 * @param {string} pinnedVersion e.g. "v26.11.1"
 * @param {{ version: string, security?: boolean }[]} releases nodejs.org/dist/index.json
 * @returns {string[]}
 */
export function missedNodeSecurityReleases(pinnedVersion, releases) {
  const major = pinnedVersion.replace(/^v/, "").split(".")[0];
  return releases
    .filter(
      (release) =>
        release.security === true &&
        release.version.replace(/^v/, "").split(".")[0] === major &&
        compareVersions(release.version, pinnedVersion) > 0
    )
    .map((release) => release.version);
}

export async function fetchNodeReleases() {
  const response = await fetch("https://nodejs.org/dist/index.json");
  if (!response.ok) throw new Error(`nodejs.org release index: HTTP ${response.status}`);
  return response.json();
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** The monthly dependency round plus its cooldown (`.github/dependabot.yml`). */
const ENGINE_PIN_MAX_AGE_DAYS = 35;

/**
 * Why the pinned llama.cpp build must move: a security fix in a later build,
 * an advisory newer than the build that names no fixed build (its text is
 * free-form), or simply its age — upstream has no stable line to wait for.
 *
 * @param {{ tag: string, publishedAt: string }} pin scripts/llama-cpp-pin.json
 * @param {{ ghsa_id: string, summary: string, published_at: string,
 *   vulnerabilities?: { patched_versions?: string | null }[] }[]} advisories
 * @param {number} now
 * @returns {string[]}
 */
export function staleEnginePin(pin, advisories, now) {
  const pinnedBuild = Number(pin.tag.slice(1));
  const pinnedAt = Date.parse(pin.publishedAt);
  const reasons = [];
  for (const advisory of advisories) {
    const fixedBuilds = (advisory.vulnerabilities ?? []).flatMap((entry) =>
      [...(entry.patched_versions ?? "").matchAll(/\bb(\d+)\b/g)].map((match) => Number(match[1]))
    );
    const missesFix =
      fixedBuilds.length > 0
        ? Math.max(...fixedBuilds) > pinnedBuild
        : Date.parse(advisory.published_at) > pinnedAt;
    if (missesFix) reasons.push(`misses the fix for ${advisory.ghsa_id} (${advisory.summary})`);
  }
  const age = Math.floor((now - pinnedAt) / DAY_MS);
  if (age > ENGINE_PIN_MAX_AGE_DAYS) reasons.push(`is ${age} days old`);
  return reasons;
}

/** @param {string} repo `owner/name` */
export async function fetchSecurityAdvisories(repo) {
  const token = process.env.GITHUB_TOKEN;
  const response = await fetch(
    `https://api.github.com/repos/${repo}/security-advisories?state=published&per_page=100`,
    { headers: token ? { authorization: `Bearer ${token}` } : {} }
  );
  if (!response.ok) throw new Error(`${repo} security advisories: HTTP ${response.status}`);
  return response.json();
}
