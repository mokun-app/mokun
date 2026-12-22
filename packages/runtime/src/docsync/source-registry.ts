import { readHarnessOwnedText } from "../tools/workspace-write/harness-fs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { DocSource } from "./types.js";
import { isSafeDocSegment } from "./version-utils.js";
import { trimTrailing } from "../utils/char-trim.js";

const SOURCES: DocSource[] = [
  {
    id: "react-official",
    tech: "react",
    baseUrl: "https://react.dev",
    pages: [
      { slug: "reference", path: "/reference/react", required: true },
      { slug: "learn", path: "/learn", required: false },
      { slug: "release-notes", path: "/blog", required: true }
    ],
    trust: "official",
    termsUrl: "https://react.dev",
    license: "MIT"
  },
  {
    id: "next-official",
    tech: "next",
    baseUrl: "https://nextjs.org",
    pages: [
      { slug: "docs", path: "/docs", required: true },
      { slug: "upgrade-guide", path: "/docs/app/guides/upgrading/version-15", required: true },
      { slug: "release-notes", path: "/blog", required: true }
    ],
    trust: "official",
    termsUrl: "https://nextjs.org",
    license: "MIT"
  },
  {
    id: "typescript-official",
    tech: "typescript",
    baseUrl: "https://www.typescriptlang.org",
    pages: [
      { slug: "handbook", path: "/docs/", required: true },
      { slug: "release-notes", path: "/docs/handbook/release-notes/overview.html", required: true },
      { slug: "tsconfig", path: "/tsconfig", required: false }
    ],
    trust: "official",
    termsUrl: "https://www.typescriptlang.org",
    license: "Apache-2.0"
  }
];

export function getDocSourcesForTech(tech: string, userSources: DocSource[] = []): DocSource[] {
  return [...SOURCES, ...userSources].filter((source) => source.tech === tech);
}

export function listAllDocSources(userSources: DocSource[] = []): DocSource[] {
  return [...SOURCES, ...userSources];
}

/**
 * Load user-defined documentation sources from `.mokun/docs/sources.json`.
 *
 * This makes docsync work for ANY library, not just the built-in three.
 * Schema (all but tech + baseUrl optional):
 * ```json
 * [
 *   {
 *     "tech": "vue",
 *     "baseUrl": "https://vuejs.org",
 *     "pages": [{ "slug": "guide", "path": "/guide/introduction.html" }],
 *     "llmsFullPath": "/llms-full.txt"
 *   }
 * ]
 * ```
 * `pages` may be empty when the site ships llms-full.txt — the fetcher probes
 * for it first anyway. The file lives in the workspace, so a cloned repo
 * controls it: `tech` and every `slug` must be one safe path segment (they
 * name folders and files under the docs root), `baseUrl` must be https, every
 * `path` must start with `/`, and `trust` is never read — a workspace file
 * cannot raise its own search weight. Invalid entries are skipped and noted,
 * never fatal.
 */
export function loadUserDocSources(workspaceRoot: string): DocSource[] {
  try {
    const raw = readHarnessOwnedText(workspaceRoot, ".mokun/docs/sources.json");
    if (raw === null) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    const sources: DocSource[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const raw = entry as Record<string, unknown>;
      const tech = typeof raw.tech === "string" ? raw.tech.trim().toLowerCase() : "";
      const baseUrl = typeof raw.baseUrl === "string" ? trimTrailing(raw.baseUrl.trim(), "/") : "";
      if (!isSafeDocSegment(tech) || !/^https:\/\//i.test(baseUrl)) {
        skipped("source", tech || "(no tech)");
        continue;
      }

      const pages = Array.isArray(raw.pages)
        ? (raw.pages as Array<Record<string, unknown>>).flatMap((p) => {
            if (!p || typeof p.slug !== "string" || typeof p.path !== "string") return [];
            if (!isSafeDocSegment(p.slug) || !isRootedPath(p.path)) {
              skipped("page", `${tech}/${p.slug}`);
              return [];
            }
            return [{ slug: p.slug, path: p.path, required: p.required === true }];
          })
        : [];

      sources.push({
        id: typeof raw.id === "string" && raw.id ? raw.id : `user-${tech}`,
        tech,
        baseUrl,
        pages,
        trust: "third_party",
        ...(typeof raw.llmsFullPath === "string" && isRootedPath(raw.llmsFullPath)
          ? { llmsFullPath: raw.llmsFullPath }
          : {})
      });
    }
    return sources;
  } catch (error) {
    noteSuppressedError("docsync.load-user-sources", error, "best-effort");
    return [];
  }
}

/** A path appended to a base URL stays on that host only when it starts with one `/`. */
function isRootedPath(value: string): boolean {
  return /^\/(?![/\\])/.test(value);
}

function skipped(kind: "source" | "page", name: string): void {
  noteSuppressedError(
    `docsync.skip-invalid-${kind}`,
    new Error(`Skipped invalid user doc ${kind} "${name}"`),
    "best-effort"
  );
}
