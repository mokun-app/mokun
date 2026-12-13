import { describe, expect, it, vi } from "vitest";

import type { ChatgptPlanStatus } from "../../provider/chatgpt-plan/chatgpt-plan-session.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_COMPANION_METHODS } from "../method-risk-map.js";
import { handleProviderAction } from "./provider-processor.js";

const SIGNED_OUT: ChatgptPlanStatus = {
  state: "signed_out",
  planUsageEnabled: false,
  usageUrl: "https://chatgpt.com/settings/usage"
};

function context(plan?: IpcServerDeps["chatgptPlan"]) {
  return { deps: { ...(plan ? { chatgptPlan: plan } : {}) } as unknown as IpcServerDeps };
}

describe("ChatGPT plan sign-in over IPC", () => {
  it("routes each method to the session", async () => {
    const plan = {
      status: vi.fn(async () => SIGNED_OUT),
      startSignIn: vi.fn(async () => ({ ...SIGNED_OUT, state: "signing_in" as const })),
      cancelSignIn: vi.fn(async () => SIGNED_OUT),
      signOut: vi.fn(async () => ({ status: SIGNED_OUT, revoked: true }))
    };
    const ctx = context(plan);
    expect(await handleProviderAction(ctx, "getChatgptPlanStatus")).toEqual({
      handled: true,
      result: SIGNED_OUT
    });
    expect(await handleProviderAction(ctx, "startChatgptPlanSignIn")).toMatchObject({
      result: { state: "signing_in" }
    });
    await handleProviderAction(ctx, "startChatgptPlanSignIn", { openBrowser: false });
    expect(plan.startSignIn).toHaveBeenLastCalledWith({ openBrowser: false });
    await handleProviderAction(ctx, "startChatgptPlanSignIn");
    expect(plan.startSignIn).toHaveBeenLastCalledWith({});
    await handleProviderAction(ctx, "cancelChatgptPlanSignIn");
    expect(await handleProviderAction(ctx, "signOutChatgptPlan")).toEqual({
      handled: true,
      result: { status: SIGNED_OUT, revoked: true }
    });
    expect(plan.cancelSignIn).toHaveBeenCalledOnce();
  });

  it("says so when the host has no sign-in", async () => {
    await expect(handleProviderAction(context(), "getChatgptPlanStatus")).rejects.toThrow(
      /not available/
    );
  });

  it("stays off the phone: the sign-in opens a browser on this Mac", () => {
    for (const method of [
      "getChatgptPlanStatus",
      "startChatgptPlanSignIn",
      "cancelChatgptPlanSignIn",
      "signOutChatgptPlan"
    ]) {
      expect(IPC_COMPANION_METHODS.has(method)).toBe(false);
    }
  });
});
