import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import {
  fetchGitHubRepo,
  parseGitHubRepoSource,
  type GitRunner
} from "../skills/registry/github-repo-fetch.js";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import { HOST_GIT_FETCH_ENV, hostGitFetchArgs } from "../workspace/host-git.js";
import { MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES } from "../tools/document/source-admission.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { DesignRefusalError, refuse, type DesignRefusal } from "./design-error.js";
import { captureWebsite } from "./design-website-capture.js";
import { parseWebsiteUrl, type WebsiteGuard } from "./design-website-fetch.js";
import { trimEnds, trimTrailing } from "../utils/char-trim.js";

/**
 * Design context sources from GitHub: a repository (or a folder of one) the
 * user names for a design system, fetched shallow into
 * `<configDir>/design-sources/<slug>/` and handed back as a path the client
 * adds to the project as a read-only path. The one GitHub fetcher does the
 * work (`skills/registry/github-repo-fetch.ts`: `ls-remote` ref resolution,
 * depth-1 clone); this module adds what a source kept on disk for the agent
 * needs:
 *
 * - only `https://github.com/<owner>/<repo>[/tree/<ref>[/<dir>]]` URLs;
 * - the host's `git`, so the user's credential helper serves private repos,
 *   never a prompt (`GIT_TERMINAL_PROMPT=0`);
 * - symlinks checked out as plain files (`core.symlinks=false`: a link in a
 *   repo must not point the agent's read grant at `~/.ssh`), no LFS smudge,
 *   no submodules;
 * - a size cap (the document plane's expanded-archive limit) enforced while
 *   git writes, and git's own timeout per call;
 * - refresh = fetch again: the new copy replaces the old one atomically.
 *
 * Any other https address is a website source (`design-website-capture.ts`),
 * captured into `<configDir>/design-sources/web/<slug>/`.
 */

const DESIGN_SOURCES_DIR = "design-sources";
const MAX_DESIGN_SOURCE_BYTES = MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES;
const SOURCE_RECORD = ".mokun-design-source.json";
const GIT_TIMEOUT_MS = 120_000;
/** How often the size watchdog measures the clone while git writes. */
const WATCH_INTERVAL_MS = 250;

export interface DesignSource {
  /** Absolute path of the fetched folder. */
  path: string;
  /** Canonical `https://github.com/<owner>/<repo>[/tree/<ref>[/<dir>]]`. */
  url: string;
  slug: string;
  ref: string;
  dir: string;
  commit?: string;
  fetchedAt: number;
  /** Set for a website capture (`ref` and `dir` are empty then). */
  kind?: "website";
}

export type DesignSourceResult = { ok: true; source: DesignSource } | DesignRefusal;

/** Bytes under `dir` (no symlinks followed), stopping early once past `cap`. */
function directoryBytes(dir: string, cap = Number.POSITIVE_INFINITY): number {
  let total = 0;
  const stack = [dir];
  while (stack.length > 0 && total <= cap) {
    const current = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch (error) {
      // A folder git is still creating or just removed: measured on the next tick.
      noteSuppressedError("design-sources.measure-dir", error, "probe");
      continue;
    }
    for (const entry of entries) {
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(abs);
      else if (entry.isFile()) {
        try {
          total += lstatSync(abs).size;
        } catch (error) {
          // Renamed by git between listing and stat (pack files): skipped this tick.
          noteSuppressedError("design-sources.measure-file", error, "probe");
        }
      }
    }
  }
  return total;
}

const SAFE_CONFIG = [
  "-c",
  "core.symlinks=false",
  "-c",
  "submodule.recurse=false",
  "-c",
  "advice.detachedHead=false"
];

/**
 * A `GitRunner` for design sources: safe config, no prompts, git's timeout,
 * and a watchdog that kills git once the folder it writes passes `capBytes`.
 * `rewrite` maps arguments (tests point the GitHub remote at a local repo).
 */
export function designSourceGitRunner(options: {
  capBytes: number;
  rewrite?: (arg: string) => string;
}): GitRunner {
  return (args, cwd) =>
    new Promise((resolve, reject) => {
      const finalArgs = hostGitFetchArgs(
        [...SAFE_CONFIG, ...args.map((arg) => options.rewrite?.(arg) ?? arg)],
        { allowLocalFile: options.rewrite !== undefined }
      );
      // `clone <url> <dir>` writes its last argument; `fetch` / `checkout` write the cwd.
      const watched =
        args[0] === "clone" ? args[args.length - 1] : args[0] === "ls-remote" ? null : cwd;
      let oversized = false;
      const child = execFile(
        "git",
        finalArgs,
        {
          cwd,
          timeout: GIT_TIMEOUT_MS,
          maxBuffer: 8 * 1024 * 1024,
          env: buildUserToolEnv(HOST_GIT_FETCH_ENV)
        },
        (error, stdout, stderr) => {
          clearInterval(timer);
          if (oversized) {
            reject(new DesignRefusalError(refuse("repo_too_large")));
          } else if (error) {
            const detail = (String(stderr || "") || error.message).trim().slice(0, 400);
            reject(new Error(`git ${args[0] ?? ""} failed: ${detail}`));
          } else {
            resolve(String(stdout));
          }
        }
      );
      const timer = setInterval(() => {
        if (!watched || !existsSync(watched)) return;
        if (directoryBytes(watched, options.capBytes) > options.capBytes) {
          oversized = true;
          child.kill("SIGKILL");
        }
      }, WATCH_INTERVAL_MS);
    });
}

/** The GitHub URL forms a design source accepts, canonicalized; null for anything else. */
export function parseDesignSourceUrl(input: string): { url: string; key: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch (error) {
    // Not a URL at all: not a source.
    noteSuppressedError("design-sources.parse-url", error, "probe");
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) {
    return null;
  }
  if (!/^(www\.)?github\.com$/i.test(parsed.hostname)) return null;
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length > 2 && segments[2] !== "tree") return null;
  if (segments.length === 3) return null;
  const source = parseGitHubRepoSource(`https://github.com/${segments.join("/")}`);
  if (!source) return null;
  const tree = source.treeSegments.join("/");
  const url = `https://github.com/${source.owner}/${source.repo}${tree ? `/tree/${tree}` : ""}`;
  return { url, key: url.toLowerCase() };
}

function slugFor(url: string, key: string): string {
  const readable = trimTrailing(
    trimEnds(
      url
        .replace(/^https:\/\/github\.com\//, "")
        .replace(/\/tree\//, "-")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-"),
      "-"
    ).slice(0, 60),
    "-"
  );
  const hash = createHash("sha1").update(key).digest("hex").slice(0, 8);
  return `${readable || "source"}-${hash}`;
}

export const designSourcesDir = (configDir: string): string =>
  path.join(configDir, DESIGN_SOURCES_DIR);

const inFlight = new Map<string, Promise<DesignSourceResult>>();

const WEBSITE_DRAFTS_DIR = "web";
const isGitHubHost = (url: URL): boolean => /(^|\.)github\.com$/i.test(url.hostname);

/** Capture a website as a design source; a GitHub address is a repository, never a site. */
export async function fetchWebsiteSource(
  input: string,
  options: { configDir: string; guard?: WebsiteGuard }
): Promise<DesignSourceResult> {
  const website = parseWebsiteUrl(input);
  if (website && isGitHubHost(website)) return refuse("url_invalid");
  const captured = await captureWebsite(input, {
    root: path.join(designSourcesDir(options.configDir), WEBSITE_DRAFTS_DIR),
    ...(options.guard ? { guard: options.guard } : {})
  });
  if (!captured.ok) return captured;
  const { draft } = captured;
  return {
    ok: true,
    source: {
      path: draft.path,
      url: draft.url,
      slug: draft.slug,
      ref: "",
      dir: "",
      fetchedAt: Date.parse(draft.capturedAt),
      kind: "website"
    }
  };
}

/**
 * Fetch (or re-fetch) a design source: a GitHub URL clones shallow, any other
 * address is captured as a website. The same address fetching already joins that run.
 */
export function fetchDesignSource(
  input: string,
  options: { configDir: string; git?: GitRunner; capBytes?: number; guard?: WebsiteGuard }
): Promise<DesignSourceResult> {
  const parsed = parseDesignSourceUrl(input);
  if (!parsed) {
    const website = parseWebsiteUrl(input);
    return website && !isGitHubHost(website)
      ? fetchWebsiteSource(input, options)
      : Promise.resolve(refuse("github_url_invalid"));
  }
  const slug = slugFor(parsed.url, parsed.key);
  const running = inFlight.get(slug);
  if (running) return running;
  const run = fetchInto(parsed.url, slug, options).finally(() => inFlight.delete(slug));
  inFlight.set(slug, run);
  return run;
}

async function fetchInto(
  url: string,
  slug: string,
  options: { configDir: string; git?: GitRunner; capBytes?: number }
): Promise<DesignSourceResult> {
  const capBytes = options.capBytes ?? MAX_DESIGN_SOURCE_BYTES;
  const root = designSourcesDir(options.configDir);
  const target = path.join(root, slug);
  const staging = path.join(root, `.${slug}-${process.pid}-${randomBytes(4).toString("hex")}`);
  let cleanupDir: string | null = null;
  try {
    const fetched = await fetchGitHubRepo(url, {
      git: options.git ?? designSourceGitRunner({ capBytes }),
      tempPrefix: "mokun-design-source-"
    });
    cleanupDir = fetched.cleanupDir;
    if (directoryBytes(fetched.sourceDir, capBytes) > capBytes) {
      throw new DesignRefusalError(refuse("repo_too_large"));
    }
    mkdirSync(root, { recursive: true });
    cpSync(fetched.sourceDir, staging, {
      recursive: true,
      filter: (source) => path.basename(source) !== ".git"
    });
    const source: DesignSource = {
      path: target,
      url,
      slug,
      ref: fetched.ref,
      dir: fetched.dir,
      ...(fetched.commit ? { commit: fetched.commit } : {}),
      fetchedAt: Date.now()
    };
    writeFileSync(
      path.join(staging, SOURCE_RECORD),
      `${JSON.stringify({ ...source, path: undefined }, null, 2)}\n`
    );
    rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
    return { ok: true, source };
  } catch (error) {
    return error instanceof DesignRefusalError
      ? error.refusal
      : refuse("fetch_failed", { detail: unknownErrorMessage(error) });
  } finally {
    if (cleanupDir) rmSync(cleanupDir, { recursive: true, force: true });
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true });
  }
}
