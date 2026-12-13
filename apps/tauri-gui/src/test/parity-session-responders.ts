/** Scripted session list, workspace tree and file responders for the parity boot. */

import {
  README_CHAT_CATALOG,
  README_CODE_CATALOG,
  README_TREE
} from "./fixtures/readme-showcase.js";

/** The scripted transport surface the responder modules register on. */
export type ParityScripted = {
  respondOk: (m: string, r: (p: unknown) => unknown) => void;
};

const catalog = [
  {
    id: "s-populated",
    title: "baue eine raytracing engine die ultra performant…",
    /* Swift sidebar shows 02.09.26 — pin the same calendar day. */
    updatedAt: Date.UTC(2026, 8, 2, 12),
    messageCount: 17
  }
];

/**
 * Swift 34-projects reference state: the finance chat workspace session list
 * with the active "analysiere diese beispiel-umsätze" session on top.
 */
const projectsCatalog = [
  // Swift 34/35: the active chat was saved "Today" and leads the recency list.
  // Titles are the runtime-shortened strings exactly as the Swift sidebar shows them.
  ["s-populated", "analysiere diese beispiel-umsätze", null, 1],
  ["s-dash", "erstelle ein dashboard für die...", [2026, 8, 8, 12], 3],
  ["s-mcp", "use github mcp", [2026, 8, 3, 9], 1],
  ["s-dash2", "Bitte erstell mir ein einfaches dashboard das im...", [2026, 8, 2, 18], 2],
  ["s-welt1", "wie hoch ist der höchste berg?", [2026, 8, 2, 15], 1],
  ["s-welt2", "wie hoch ist der höchste berg?", [2026, 8, 2, 13], 1],
  ["s-ai", "wie funktioniert ein raytracer im detail...", [2026, 8, 2, 11], 1],
  ["s-llms", "erkläre mir pfadverfolgung", [2026, 8, 2, 10], 2],
  ["s-research1", "Deep research Raytracing Hardware Beschleunigung", [2026, 8, 2, 8], 1],
  ["s-research2", "Deep research Raytracing Denoiser Vergleich", [2026, 8, 2, 6], 1]
].map(([id, title, at, messageCount]) => ({
  id: String(id),
  title: String(title),
  updatedAt: Array.isArray(at) ? new Date(at[0]!, at[1]!, at[2]!, at[3]!).getTime() : Date.now(),
  messageCount: Number(messageCount)
}));

/**
 * Swift 04-inspector-tab-0 workspace: hidden build/index folders, the
 * PhotonForge Xcode project and Plan.MD at the root. Directories end in "/";
 * the runtime sorts folders first, then case-insensitively by path.
 */
const PARITY_WORKSPACE_TREE = [
  ".build/",
  ".build/debug/",
  ".codegraph/",
  ".codegraph/index.db",
  ".mokun/",
  ".mokun/project-map.json",
  "PhotonForge/",
  "PhotonForge/PhotonForge/",
  "PhotonForge/PhotonForge.xcodeproj/",
  "PhotonForge/PhotonForge/ContentView.swift",
  "PhotonForge/PhotonForge/PhotonForgeApp.swift",
  "PhotonForge/PhotonForge/RayTracing.metal",
  "PhotonForge/PhotonForge/Renderer.swift",
  "Plan.MD"
];

/** `.mokun/project-map.json`: 10 paths on disk + the planned `index.html`. */
const PARITY_PROJECT_MAP = JSON.stringify({
  entries: [
    ...[
      "Plan.MD",
      "PhotonForge/PhotonForge.xcodeproj",
      "PhotonForge/PhotonForge/ContentView.swift",
      "PhotonForge/PhotonForge/PhotonForgeApp.swift",
      "PhotonForge/PhotonForge/RayTracing.metal",
      "PhotonForge/PhotonForge/Renderer.swift",
      "PhotonForge/PhotonForge/Scene.swift",
      "PhotonForge/PhotonForge/Camera.swift",
      "PhotonForge/PhotonForge/Materials.swift",
      "PhotonForge/PhotonForge/Assets.xcassets"
    ].map((path) => ({ path, status: "exists" })),
    { path: "index.html", status: "planned", role: "entry" }
  ]
});

const PARITY_GIT_CHANGES = {
  success: true,
  files: [
    {
      id: "src/renderer.swift",
      path: "src/renderer.swift",
      status: " M",
      patch: "@@ -12,7 +12,9 @@\n context line\n-old value\n+new value",
      hunks: [
        {
          id: "hunk-0",
          header: "@@ -12,7 +12,9 @@",
          lines: [
            { raw: " context line", kind: "context" },
            { raw: "-old value", kind: "removed" },
            { raw: "+new value", kind: "added" },
            { raw: " context line 2", kind: "context" }
          ]
        }
      ],
      insertions: 1,
      deletions: 1,
      isUntracked: false
    },
    {
      id: "RayTracing.metal",
      path: "Shaders/RayTracing.metal",
      status: "??",
      patch: "",
      hunks: [],
      insertions: 0,
      deletions: 0,
      isUntracked: true
    }
  ]
};

/** Session list, switch/rename/delete, git changes, workspace files and inspector shell. */
export function registerSessionResponders(scripted: ParityScripted, params: URLSearchParams): void {
  const readme = params.get("fixture") === "readme";
  scripted.respondOk("listSessions", () => ({
    sessions: readme
      ? params.get("surface") === "chat"
        ? README_CHAT_CATALOG
        : README_CODE_CATALOG
      : params.get("fixture") === "projects" || params.get("fixture") === "chat-transcript"
        ? projectsCatalog
        : catalog
  }));
  scripted.respondOk("switchSession", () => ({ success: true }));
  scripted.respondOk("createSession", () => ({ sessionId: "s-fresh" }));
  scripted.respondOk("renameSession", () => ({ success: true }));
  scripted.respondOk("deleteSession", () => ({ success: true }));
  // Swift 04–07 were captured in a workspace without a git repository (no
  // Changes tab). `git=1` restores the working-tree fixture for the
  // Changes/diff review capture.
  scripted.respondOk("loadWorkspaceGitChanges", () =>
    params.get("git") === "1"
      ? PARITY_GIT_CHANGES
      : {
          success: false,
          error: "fatal: not a git repository (or any of the parent directories): .git"
        }
  );
  scripted.respondOk("listWorkspaceFiles", (params) => {
    const request = (params ?? {}) as { path?: string; depth?: number; includeHidden?: boolean };
    const base = request.path ?? "";
    const depth = request.depth ?? 4;
    const prefix = base.length > 0 ? `${base}/` : "";
    const entries = (readme ? README_TREE : PARITY_WORKSPACE_TREE)
      .filter((path) => {
        if (!path.replace(/\/$/, "").startsWith(prefix)) return false;
        const rest = path.replace(/\/$/, "").slice(prefix.length);
        if (rest.length === 0 || rest.split("/").length > depth) return false;
        return (
          request.includeHidden === true || !rest.split("/").some((part) => part.startsWith("."))
        );
      })
      .map((path) => {
        const clean = path.replace(/\/$/, "");
        return {
          path: clean,
          name: clean.split("/").pop() ?? clean,
          isDirectory: path.endsWith("/")
        };
      });
    return { success: true, entries, truncated: false };
  });
  scripted.respondOk("readWorkspaceFile", (params) =>
    (params as { path?: string } | undefined)?.path === ".mokun/project-map.json"
      ? {
          success: true,
          content: readme ? JSON.stringify({ entries: [] }) : PARITY_PROJECT_MAP,
          modifiedAtMs: Date.now()
        }
      : {
          success: true,
          content:
            "import MetalKit\n\nfinal class Renderer: NSObject, MTKViewDelegate { /* … */ }\n",
          modifiedAtMs: Date.now()
        }
  );
  scripted.respondOk("writeWorkspaceFile", () => ({ success: true, modifiedAtMs: 9 }));
}
