import { describe, expect, it } from "vitest";

import { buildSkillWorkspacePolicy } from "../../../skills/skill-workspace-policy.js";
import {
  applySubAgentPerCallGuard,
  resolveSubAgentGuardContext
} from "../../sub-agent/sub-agent-per-call-guards.js";
import { skillWriteScopeRefusal } from "./skill-write-scope.js";

const policy = buildSkillWorkspacePolicy(true, ["/opt/skills/demo"], "/work/chat");
const twoFiles = JSON.stringify({
  files: [
    { path: "skill_output/ok.txt", old_text: "a", new_text: "b" },
    { path: "artifacts/report.md", old_text: "a", new_text: "b" }
  ]
});

describe("skill write scope over every path of a call", () => {
  it("refuses a multi-file write whose second path is a managed artifact", () => {
    const refusal = skillWriteScopeRefusal("workspace_edit_anchored", twoFiles, policy);
    expect(refusal).toMatchObject({
      guardId: "skill_artifact_scope",
      subject: "artifacts/report.md"
    });
  });

  it("lets a write that stays in scope through", () => {
    const args = JSON.stringify({ files: [{ path: "skill_output/a.txt" }] });
    expect(skillWriteScopeRefusal("workspace_edit_anchored", args, policy)).toBeUndefined();
  });

  it("refuses the same call in a sub-agent", async () => {
    const ctx = {
      ...resolveSubAgentGuardContext({
        parentBrief: {
          harness: {
            servingClass: "hosted",
            greenfieldMode: false,
            stackBootstrapped: false,
            scaffoldEstablished: false,
            bootstrapRecovery: "off"
          },
          skillWorkspacePolicy: policy
        },
        cwd: "/work/chat",
        agentType: "general"
      })
    };
    const result = await applySubAgentPerCallGuard(
      {
        id: "c1",
        type: "function",
        function: { name: "workspace_edit_anchored", arguments: twoFiles }
      },
      ctx
    );
    expect(result).toMatchObject({ blocked: true, guardId: "skill_artifact_scope" });
  });
});
