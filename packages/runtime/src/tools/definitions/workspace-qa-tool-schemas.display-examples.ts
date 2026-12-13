import type { ToolDisplayExamples } from "../tool-display-examples.js";

const FINDINGS = [
  {
    severity: "warning",
    file: "src/app.js",
    rule: "unused-export",
    message: "Export formatDate is never imported."
  },
  { severity: "info", file: "src/util.js", rule: "note", message: "Helper could be shared." }
];

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  workspace_browser_verify: {
    success: JSON.stringify({
      success: true,
      url: "http://localhost:4173/",
      summary: "Page loaded and 1 check passed.",
      evaluate_results: [{ label: "Heading is visible", success: true }]
    }),
    shows: ["facts", "checks"],
    outcome: "all 1 passed"
  },
  workspace_web_smoke: {
    success: JSON.stringify({
      success: true,
      summary: "Web smoke passed for index.html (integration + syntax + HTTP).",
      html_path: "index.html",
      script_count: 2,
      checks: [{ check: "http-smoke", success: true, output: "GET /index.html → 200, 1204 bytes" }]
    }),
    shows: ["facts", "checks"],
    outcome: "all 1 passed",
    failure: JSON.stringify({
      success: false,
      summary: "Web smoke failed: http.",
      error: "GET / returned 500",
      checks: [{ check: "http", success: false, output: "500" }]
    })
  },
  workspace_consistency_check: {
    success: JSON.stringify({
      success: true,
      summary: "0 error(s), 1 warning(s).",
      findings: FINDINGS.slice(0, 1)
    }),
    shows: ["facts", "checks"],
    outcome: "1 finding"
  },
  workspace_contract_check: {
    success: JSON.stringify({
      success: true,
      summary:
        "Contract check passed with 1 naming-drift warning(s) — advisory, review or rename if intentional.",
      findings: [
        {
          severity: "warning",
          file: "src/user.ts",
          rule: "naming-drift",
          message: "userName and username look alike."
        }
      ]
    }),
    shows: ["facts", "checks"],
    outcome: "1 finding"
  },
  workspace_integration_check: {
    success: JSON.stringify({
      success: true,
      summary: "Integration check passed with 1 warning(s).",
      error_count: 0,
      warning_count: 1,
      findings: FINDINGS.slice(0, 1)
    }),
    shows: ["facts", "checks"],
    outcome: "1 warning"
  },
  workspace_asset_integration_check: {
    success: JSON.stringify({
      success: true,
      summary: "Asset integration check passed with 1 warning(s).",
      error_count: 0,
      warning_count: 1,
      findings: [
        { severity: "warning", file: "index.html", message: "Image hero.png has no alt text." }
      ]
    }),
    shows: ["facts", "checks"],
    outcome: "1 warning"
  },
  workspace_perf_scan: {
    success: JSON.stringify({
      success: true,
      summary: "0 error(s), 1 warning(s), 1 info note(s) across 2 interactive file(s).",
      findings: FINDINGS
    }),
    shows: ["facts", "checks"],
    outcome: "2 findings"
  },
  workspace_quality_scan: {
    success: JSON.stringify({
      success: true,
      scanned_files: 14,
      error_count: 0,
      warning_count: 1,
      summary: "Quality scan passed with 1 warning(s). Review before shipping.",
      findings: FINDINGS
    }),
    shows: ["facts", "checks"],
    outcome: "1 warning"
  },
  workspace_package_security_check: {
    success: JSON.stringify({
      success: true,
      summary: "Package security check passed with 1 warning(s).",
      findings: [
        {
          severity: "warning",
          rule: "no-lockfile",
          message: "No lockfile found.",
          file: "package.json"
        }
      ]
    }),
    shows: ["facts", "checks"],
    outcome: "1 finding"
  },
  workspace_environment_check: {
    success: JSON.stringify({
      success: true,
      summary: "0 error(s), 1 warning(s) in environment preflight.",
      findings: [
        {
          severity: "warning",
          rule: "missing-env",
          message: ".env.example lists API_URL but .env is missing.",
          file: ".env"
        }
      ]
    }),
    shows: ["facts", "checks"],
    outcome: "1 finding"
  },
  workspace_verify_project: {
    success: JSON.stringify({
      success: true,
      partial: false,
      summary: "All 3 checks passed.",
      check_count: 3,
      executed_count: 3,
      skipped_count: 0,
      failed_checks: [],
      findings: [],
      checks: [
        { check: "typecheck", success: true, output: "ok" },
        { check: "lint", success: false, output: "src/garden.ts: unused variable" }
      ]
    }),
    shows: ["facts", "checks"],
    outcome: "1 of 2 passed"
  }
};
