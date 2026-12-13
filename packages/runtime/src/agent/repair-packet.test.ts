import { describe, expect, it } from "vitest";

import { buildRepairPacket } from "./repair-packet.js";

describe("repair packet", () => {
  it("turns failures into one bounded required action", () => {
    const packet = buildRepairPacket([
      {
        check: "behavioral_verify",
        success: false,
        summary: "Right input moved the player left.",
        findings: [
          {
            message: "Assertion failed: right increases player x (value=false)",
            file: "index.html"
          }
        ]
      }
    ]);
    expect(packet?.failures[0]).toMatchObject({
      check: "behavioral_verify",
      targets: ["index.html"]
    });
    expect(packet?.failures[0]?.required_next_action).toContain("state-transition symbol");
    expect(packet?.failures[0]?.forbidden_actions).toContain(
      "change labels or key bindings without reproducing the state transition"
    );
    expect(packet?.status).toBe("repair_required");
  });

  it("returns no packet when all checks passed", () => {
    expect(
      buildRepairPacket([
        { check: "behavioral_verify", success: true, summary: "ok", findings: [] }
      ])
    ).toBeNull();
  });

  it("orders by general check family, never by a framework name or user text", () => {
    const failing = (check: string) => ({
      check,
      success: false,
      summary: `${check} failed`,
      findings: []
    });
    const packet = buildRepairPacket([
      failing("workspace_verify_project"),
      failing("orm-validate"),
      failing("framework-build"),
      failing("eslint"),
      failing("typecheck")
    ]);
    expect(packet?.failures.map((f) => f.check)).toEqual([
      "typecheck",
      "eslint",
      "orm-validate",
      "framework-build",
      "workspace_verify_project"
    ]);
  });

  it("still prefers failures that cite a file", () => {
    const packet = buildRepairPacket([
      { check: "typecheck", success: false, summary: "tsc failed", findings: [] },
      {
        check: "eslint",
        success: false,
        summary: "lint failed",
        findings: [{ message: "no-unused-vars", file: "src/a.ts" }]
      }
    ]);
    expect(packet?.failures[0]?.check).toBe("eslint");
  });
});
