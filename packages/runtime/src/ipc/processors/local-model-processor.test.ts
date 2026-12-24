import { describe, expect, it, vi } from "vitest";

import { HubError } from "../../local-engine/hub-library.js";
import type { LocalLibrary } from "../../local-engine/local-library.js";
import { FolderTooWide } from "../../local-engine/model-folders.js";
import { RefusedStartOption } from "../../local-engine/start-options.js";
import { handleLocalModelAction } from "./local-model-processor.js";

const depsWith = (library: Partial<LocalLibrary>) => ({
  deps: { localLibrary: library as LocalLibrary }
});

describe("handleLocalModelAction", () => {
  it("leaves other methods alone and refuses without an engine", async () => {
    expect(await handleLocalModelAction({ deps: {} }, "listSessions", {})).toEqual({
      handled: false
    });
    expect(await handleLocalModelAction({ deps: {} }, "getLocalLibrary", undefined)).toEqual({
      handled: true,
      result: { success: false, code: "unavailable" }
    });
  });

  it("hands a download to the library", async () => {
    const download = vi.fn(async () => "acme/Finch-4B-GGUF:Q8_0");
    const params = { repo: "acme/Finch-4B-GGUF", version: "Q8_0" };
    expect(
      await handleLocalModelAction(depsWith({ download }), "downloadLocalModel", params)
    ).toEqual({ handled: true, result: { success: true, id: "acme/Finch-4B-GGUF:Q8_0" } });
    expect(download).toHaveBeenCalledWith("acme/Finch-4B-GGUF", "Q8_0");
  });

  it("signs in and out at the hub", async () => {
    const account = { signIn: vi.fn(), cancelSignIn: vi.fn(), signOut: vi.fn() };
    const deps = depsWith({ account: account as unknown as LocalLibrary["account"] });
    for (const method of ["signInToHub", "cancelHubSignIn", "signOutOfHub"]) {
      expect(await handleLocalModelAction(deps, method, undefined)).toEqual({
        handled: true,
        result: { success: true }
      });
    }
    expect(account.signIn).toHaveBeenCalledOnce();
    expect(account.cancelSignIn).toHaveBeenCalledOnce();
    expect(account.signOut).toHaveBeenCalledOnce();
  });

  it("asks about makers by name only", async () => {
    const makers = vi.fn(async () => [{ id: "finch-ai", name: "Finch AI" }]);
    expect(
      await handleLocalModelAction(depsWith({ makers }), "getModelMakers", {
        ids: ["finch-ai", 7, null]
      })
    ).toEqual({
      handled: true,
      result: { success: true, makers: [{ id: "finch-ai", name: "Finch AI" }] }
    });
    expect(makers).toHaveBeenCalledWith(["finch-ai"]);
  });

  it("tells which start option stands in the way of saving", async () => {
    const customize = vi.fn(() => Promise.reject(new RefusedStartOption("--tools")));
    const params = { id: "acme/Finch-4B-GGUF:Q8_0", choices: { startOptions: "--tools all" } };
    expect(
      await handleLocalModelAction(depsWith({ customize }), "customizeLocalModel", params)
    ).toEqual({ handled: true, result: { success: false, code: "refused" } });
  });

  it("refuses a folder that holds everything", async () => {
    const useFolder = vi.fn(() => Promise.reject(new FolderTooWide("home")));
    const params = { path: "/home/alice", use: "search" };
    expect(
      await handleLocalModelAction(depsWith({ useFolder }), "useLocalModelFolder", params)
    ).toEqual({ handled: true, result: { success: false, code: "too-wide" } });
  });

  it("answers with the hub's reason and passes other errors on", async () => {
    const busy = vi.fn(() => Promise.reject(new HubError("busy", "Too many requests")));
    expect(
      await handleLocalModelAction(depsWith({ search: busy }), "searchLocalModels", { words: "x" })
    ).toEqual({ handled: true, result: { success: false, code: "busy" } });
    const broken = vi.fn(() => Promise.reject(new Error("broken")));
    await expect(
      handleLocalModelAction(depsWith({ search: broken }), "searchLocalModels", { words: "x" })
    ).rejects.toThrow("broken");
  });
});
