import { describe, expect, it } from "vitest";

import { handleAppStatusTool } from "../tools/definitions/handlers/app-status-tool-handlers.js";
import { RELEASE_VERSION } from "../contracts/release-version.js";
import { renderAppStatus, type AppStatusSnapshot } from "./app-status.js";

const SNAPSHOT: AppStatusSnapshot = {
  surface: "code",
  model: { id: "sample-coder-14b", provider: "lmstudio", local: true },
  providers: ["lmstudio", "opencodego"],
  thinking: "high",
  approvalMode: "accept-edits",
  sandbox: "prefer",
  writeReview: "risky",
  memory: false,
  skills: { enabled: true, installed: 4, turnedOff: 1 },
  connectors: {
    enabled: true,
    servers: [
      { name: "tickets", state: "connected" },
      { name: "calendar", state: "needs_sign_in" }
    ]
  },
  notifications: "important",
  agentsPaused: false
};

describe("mokun_app_status", () => {
  it("reports the snapshot with the release and the computer", () => {
    expect(JSON.parse(renderAppStatus(SNAPSHOT, "linux"))).toEqual({
      success: true,
      app: { version: RELEASE_VERSION, platform: "Linux" },
      ...SNAPSHOT
    });
  });

  it("passes on only the fields it declares, whatever else the host puts in", () => {
    const smuggled = {
      ...SNAPSHOT,
      apiKey: "sk-invented-0000",
      model: { ...SNAPSHOT.model!, baseUrl: "https://llm.example.invalid/v1" },
      connectors: {
        enabled: true,
        servers: [{ name: "tickets", state: "connected", token: "tok-invented" }]
      }
    } as unknown as AppStatusSnapshot;
    const text = renderAppStatus(smuggled, "darwin");
    for (const secret of ["sk-invented-0000", "llm.example.invalid", "tok-invented"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("says so when the host reports nothing, and ignores other tools", async () => {
    expect(JSON.parse((await handleAppStatusTool("mokun_app_status", {}))!)).toEqual({
      success: false,
      error: "This Mokun host does not report its settings."
    });
    expect(await handleAppStatusTool("load_skill", { readAppStatus: () => SNAPSHOT })).toBeNull();
    expect(
      JSON.parse(
        (await handleAppStatusTool("mokun_app_status", { readAppStatus: () => SNAPSHOT }))!
      )
    ).toMatchObject({ success: true, surface: "code" });
  });
});
