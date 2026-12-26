import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
import { WORKSPACE_BROWSER_VERIFY_TOOL_SCHEMA } from "./workspace-browser-verify-tool-schema.js";

export const WORKSPACE_QA_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_consistency_check",
      description:
        "Lightweight QA on changed files (imports, spelling drift). Not tests. How: optional {paths}. After multi-file edits, before verify_project. Checks relative imports, named import/export consistency, and suspicious identifier spelling drift.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional relative file paths to check. Defaults to git changed files when available."
          },
          max_files: {
            type: "integer",
            description: "Maximum files to inspect. Defaults to 80."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_contract_check",
      description:
        "Shared-name contract check (.mokun/project-contracts.json). Not tests. How: optional {paths}. After greenfield multi-file edits when exported names, routes, storage keys, env keys, events, and CSS bindings must stay consistent.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional relative file paths changed in this slice. Helps classify new candidates against existing canonical names."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_integration_check",
      description:
        "Vanilla HTML/IIFE wiring check (duplicate globals, boot functions, local refs). Not a browser. How: optional {paths}. After multi-script HTML work — catches wiring bugs that import-based consistency checks miss.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional relative file paths to check. Defaults to git changed files when available."
          },
          max_files: {
            type: "integer",
            description: "Maximum files to inspect. Defaults to 80."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_asset_integration_check",
      description:
        "Check researched/downloaded assets are referenced from code. Not a visual QA. How: optional {paths}. After image/zip acquisition — catches packs that were researched but never wired.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional relative file paths to check. Defaults to git changed files when available."
          },
          max_files: {
            type: "integer",
            description: "Maximum files to inspect. Defaults to 120."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_web_smoke",
      description:
        "One-shot local HTML smoke (integration + fetch). How: optional {html_path}. Prefer this over python http.server loops. Runs integration check + node --check, serves on a free port, fetches, then shuts down.",
      parameters: {
        type: "object",
        properties: {
          html_path: {
            type: "string",
            description:
              "Relative path to index.html. Auto-detects index.html, public/index.html, dist/index.html, build/index.html, or a one-level */index.html when omitted."
          },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Optional extra JS paths to include in integration scan."
          }
        },
        required: []
      }
    }
  },
  WORKSPACE_BROWSER_VERIFY_TOOL_SCHEMA,
  {
    type: "function",
    function: {
      name: "workspace_perf_scan",
      description:
        "Static perf heuristics on changed source (hot-loop drawing, duplicate renders). Not a benchmark. How: optional {paths}. Flags ctx.filter/shadowBlur in hot loops, unbounded entity counts, duplicate render loops, and orphan modules.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional relative file paths to scan. Defaults to git changed files when available."
          },
          max_files: {
            type: "integer",
            description: "Maximum files to inspect. Defaults to 60."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_quality_scan",
      description:
        "Maintainability scan (god files, dupes, secrets). Not eslint. How: optional {paths}. After 2+ code files, before done. Flags 400+ line files, duplicated logic, repeated literals, eval/innerHTML/hardcoded secrets, and stale dependency hints.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional relative file paths to scan. Defaults to git changed files when available."
          },
          max_files: {
            type: "integer",
            description: "Maximum files to inspect. Defaults to 60."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_package_security_check",
      description:
        "Node supply-chain scan (lockfile, lifecycle scripts, typosquats). Not npm audit. How: no args. After package.json edits, before npm install. Mokun QA gate enforces this when manifests change.",
      parameters: {
        type: "object",
        properties: {},
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_environment_check",
      description:
        "Environment preflight (Node engines vs running version, missing .env, Docker socket). Not a runtime probe. How: no args. Before first run or after toolchain changes — catches mismatches that cause confusing failures later.",
      parameters: {
        type: "object",
        properties: {},
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_verify_project",
      description:
        "Canonical deterministic project verify frontdoor (typecheck/lint/tests/audit plus selected static QA). Not a single test runner via shell. How: {paths?, profile?: default|full, checks?: [consistency, contract, quality, perf, integration, asset_integration, web_smoke, package_security, environment]}. `workspace_browser_verify` stays separate for browser evidence. Returns structured JSON with `partial: true` when too few checks ran. `success: true` only when executed checks pass.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Optional changed paths: scopes lint and runs only their related tests."
          },
          include_tests: {
            type: "boolean",
            description: "Run package test script when present. Default true."
          },
          include_audit: {
            type: "boolean",
            description: "Run dependency audit when package.json exists. Default true."
          },
          include_quality_scan: {
            type: "boolean",
            description: "Include maintainability and code-quality heuristics. Default true."
          },
          profile: {
            type: "string",
            enum: ["default", "full"],
            description:
              "default = the project checks only; full = the project checks plus every applicable static QA check."
          },
          checks: {
            type: "array",
            items: {
              type: "string",
              enum: [
                "consistency",
                "contract",
                "quality",
                "perf",
                "integration",
                "asset_integration",
                "web_smoke",
                "package_security",
                "environment"
              ]
            },
            description:
              "Optional deterministic static QA selection. Duplicate names are ignored; checks run in canonical order."
          }
        },
        required: []
      }
    }
  }
];

export const WORKSPACE_QA_TOOL_SCHEMAS_ICONS = toolIcons({
  browser: ["workspace_web_smoke", "workspace_browser_verify"],
  search: [
    "workspace_consistency_check",
    "workspace_contract_check",
    "workspace_integration_check",
    "workspace_asset_integration_check",
    "workspace_perf_scan",
    "workspace_quality_scan",
    "workspace_package_security_check",
    "workspace_environment_check",
    "workspace_verify_project"
  ]
});
