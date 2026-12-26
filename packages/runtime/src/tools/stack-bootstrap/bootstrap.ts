import {
  loadProjectMap,
  saveProjectMap,
  syncProjectMapFromDisk
} from "../../agent/project-map/project-map-store.js";
import { withToolResultChrome } from "../tool-result/tool-result-outcome.js";
import { attachWrittenPaths } from "../write-result-contract.js";
import {
  bootstrapGoStack,
  bootstrapRailsStack,
  bootstrapRustStack,
  bootstrapVanillaWeb
} from "./executor-ecosystems.js";
import { bootstrapPythonStack } from "./executor-python.js";
import { bootstrapSwiftStack } from "./executor-swift.js";
import { bootstrapNodeStack, detectNodeStackFromDisk, nodeStackFromId } from "./executor-node.js";
import { listNodeStackSummaries } from "./node-manifest.js";
import { readBootstrapMarker, writeBootstrapMarker } from "../../agent/project-map/stack-marker.js";
import {
  stackFamily,
  isValidStackId,
  listValidStackIds
} from "../../agent/project-map/stack-selection.js";
import type {
  BootstrapStackResult,
  StackId,
  StackSummary
} from "../../agent/project-map/stack-bootstrap-types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const STACK_CATALOG: StackSummary[] = [
  ...listNodeStackSummaries().map((s) => ({
    id: s.id as StackId,
    family: "node" as const,
    label: s.label,
    description: s.description
  })),
  {
    id: "vanilla-web",
    family: "vanilla",
    label: "Vanilla HTML/CSS/JS",
    description: "Static multi-file web app — no package manager."
  },
  {
    id: "python-app",
    family: "python",
    label: "Python app (pyproject + venv)",
    description: "src layout, pytest, ruff — venv isolated installs."
  },
  {
    id: "python-flask",
    family: "python",
    label: "Flask API",
    description: "Flask app with venv and pinned deps."
  },
  {
    id: "django",
    family: "python",
    label: "Django project",
    description: "django-admin or template config + venv."
  },
  {
    id: "rust-cli",
    family: "rust",
    label: "Rust CLI (cargo)",
    description: "cargo init + cargo build."
  },
  {
    id: "rust-lib",
    family: "rust",
    label: "Rust library",
    description: "cargo init --lib + cargo build."
  },
  {
    id: "go-cli",
    family: "go",
    label: "Go CLI",
    description: "go mod init + go build."
  },
  {
    id: "swift-spm-cli",
    family: "swift",
    label: "Swift SPM CLI",
    description: "Swift Package Manager executable."
  },
  {
    id: "swiftui-macos-spm",
    family: "swift",
    label: "SwiftUI macOS (SPM)",
    description: "SwiftUI app — open Package.swift in Xcode."
  },
  {
    id: "swiftui-xcode-macos",
    family: "swift",
    label: "SwiftUI macOS (Xcode project)",
    description: "Bundled .xcodeproj template + swift build verify."
  },
  {
    id: "rails-api",
    family: "ruby",
    label: "Rails API",
    description: "rails new --api or Gemfile scaffold + bundle install."
  }
];

export function listAllStackSummaries(): StackSummary[] {
  return STACK_CATALOG;
}

/** The catalog as the answer to a call that names no stack: the model picks the id, nothing is scaffolded. */
function stackCatalogAnswer(): BootstrapStackResult {
  const lines = STACK_CATALOG.map((s) => `- ${s.id}: ${s.label} — ${s.description}`);
  return {
    ok: true,
    stack: "vanilla-web",
    family: "vanilla",
    action: "status",
    message: `Nothing was scaffolded. Call workspace_bootstrap_stack with action bootstrap and one stack id, or write the manifests yourself:\n${lines.join("\n")}`
  };
}

async function syncProjectMapOptional(workspaceRoot: string): Promise<void> {
  try {
    const map = loadProjectMap(workspaceRoot);
    if (map) {
      await saveProjectMap(workspaceRoot, await syncProjectMapFromDisk(workspaceRoot, map));
    }
  } catch (error) {
    noteSuppressedError("bootstrap.syncProjectMapOptional", error);
  }
}

async function runBootstrapForStack(
  workspaceRoot: string,
  stackId: StackId,
  options: { force?: boolean }
): Promise<BootstrapStackResult> {
  const family = stackFamily(stackId);
  if (nodeStackFromId(stackId)) {
    return bootstrapNodeStack(workspaceRoot, stackId, options);
  }
  switch (stackId) {
    case "vanilla-web":
      return bootstrapVanillaWeb(workspaceRoot, stackId);
    case "python-app":
    case "python-flask":
    case "django":
      return bootstrapPythonStack(workspaceRoot, stackId, options);
    case "rust-cli":
    case "rust-lib":
      return bootstrapRustStack(workspaceRoot, stackId, options);
    case "go-cli":
      return bootstrapGoStack(workspaceRoot, stackId, options);
    case "swift-spm-cli":
    case "swiftui-macos-spm":
    case "swiftui-xcode-macos":
      return bootstrapSwiftStack(workspaceRoot, stackId, options);
    case "rails-api":
      return bootstrapRailsStack(workspaceRoot, stackId);
    default:
      return {
        ok: false,
        stack: stackId,
        family,
        action: "bootstrap",
        message: "",
        error: `Unsupported stack "${stackId}".`
      };
  }
}

export async function getBootstrapStackStatus(
  workspaceRoot: string
): Promise<BootstrapStackResult> {
  const marker = await readBootstrapMarker(workspaceRoot);
  if (marker) {
    return {
      ok: true,
      stack: marker.stack,
      family: marker.family,
      action: "status",
      message: `Bootstrapped stack \`${marker.stack}\` at ${marker.bootstrappedAt}. Edit source files and run workspace_verify_project.`
    };
  }

  return {
    ok: false,
    stack: "vanilla-web",
    family: "vanilla",
    action: "status",
    message:
      "Workspace not bootstrapped — call workspace_bootstrap_stack with action bootstrap and a stack id from `list`."
  };
}

export async function bootstrapStack(
  workspaceRoot: string,
  options: {
    action?: string;
    stack?: string;
    force?: boolean;
  } = {}
): Promise<BootstrapStackResult> {
  const action = options.action?.trim().toLowerCase() ?? "bootstrap";

  if (action === "list") return stackCatalogAnswer();

  if (action === "status") {
    return getBootstrapStackStatus(workspaceRoot);
  }

  if (action !== "bootstrap") {
    return {
      ok: false,
      stack: "vanilla-web",
      family: "vanilla",
      action: "bootstrap",
      message: "",
      error: `Unknown action "${action}". Use bootstrap, status, or list.`
    };
  }

  const requested = options.stack?.trim().toLowerCase();
  if (!requested || requested === "auto") return stackCatalogAnswer();
  if (!isValidStackId(requested)) {
    return {
      ok: false,
      stack: "vanilla-web",
      family: "vanilla",
      action: "bootstrap",
      message: "",
      error: `Unknown stack "${requested}" - nothing was bootstrapped. Valid stack ids: ${listValidStackIds().join(", ")}.`
    };
  }
  const stackId: StackId = requested;

  const result = await runBootstrapForStack(workspaceRoot, stackId, {
    ...(options.force !== undefined ? { force: options.force } : {})
  });

  if (result.ok) {
    await writeBootstrapMarker(workspaceRoot, {
      stack: result.stack,
      family: result.family
    });
    await syncProjectMapOptional(workspaceRoot);
  }

  return result;
}

export function formatBootstrapToolResult(
  result: BootstrapStackResult,
  refusedPaths: readonly string[] = []
): string {
  if (result.error) {
    const body = [result.error, result.message].filter(Boolean).join("\n").trim();
    return withToolResultChrome("failure", body);
  }
  const files = (result.filesWritten ?? [])
    .map((p) => p.replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter(Boolean);
  const wroteThisExecution = result.action !== "status";
  const writtenPaths = wroteThisExecution
    ? [".mokun/stack-bootstrap.json", ...files.filter((p) => p !== ".mokun/stack-bootstrap.json")]
    : files;
  return JSON.stringify(
    attachWrittenPaths(
      {
        success: true,
        message: result.message,
        stack: result.stack,
        family: result.family,
        action: result.action,
        filesWritten: files,
        ...(refusedPaths.length > 0
          ? {
              filesNotWritten: [...refusedPaths],
              notWrittenReason:
                "a directory above these paths is a symbolic link, so nothing was written through it; replace the link with a real folder and run the bootstrap again"
            }
          : {})
      },
      writtenPaths,
      wroteThisExecution ? undefined : "status_only"
    )
  );
}

export { detectNodeStackFromDisk };
