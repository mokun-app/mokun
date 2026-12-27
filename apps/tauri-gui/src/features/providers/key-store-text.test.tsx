// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type {
  CredentialBridge,
  CredentialStatus
} from "../../infrastructure/tauri/credential-bridge.js";
import {
  keyHintText,
  keyListFooterText,
  onboardingKeyText,
  savedKeyText,
  useKeyStoreName,
  type KeyStore
} from "./key-store-text.js";

const bridge = (answer: Omit<CredentialStatus, "key" | "present">): CredentialBridge => ({
  status: async (keys) => keys.map((key) => ({ key, present: false, ...answer })),
  set: async () => undefined,
  clear: async () => undefined
});

const sentences = (store: KeyStore): string[] => [
  savedKeyText(store),
  keyHintText(store),
  keyListFooterText(store),
  onboardingKeyText(store)
];

const keychain = { name: "Keychain" };

afterEach(cleanup);

describe("where a key is kept", () => {
  it.each([
    ["the OS store", { persistent: true, store: "os" as const }, keychain],
    ["Mokun's file", { persistent: true, store: "file" as const }, "file"],
    ["memory", { persistent: false, store: "memory" as const }, "memory"],
    ["an earlier key still in memory", { persistent: false, store: "os" as const }, "memory"],
    ["a shell without `store`, persistent", { persistent: true }, keychain],
    ["a shell without `store`, not persistent", { persistent: false }, "memory"]
  ])("reads %s", async (_case, answer, expected) => {
    const shell = bridge(answer);
    const { result } = renderHook(() => useKeyStoreName("macos", shell, 0));
    await waitFor(() => expect(result.current).toEqual(expected));
  });

  it("names the OS store, the file or the end of the session", () => {
    for (const sentence of sentences(keychain)) expect(sentence).toContain("Keychain");
    for (const sentence of sentences("file")) {
      expect(sentence).toContain("encrypted");
      expect(sentence).not.toContain("Keychain");
      expect(sentence).not.toContain("never in a file");
    }
    for (const sentence of sentences("memory")) expect(sentence).toContain("until");
  });
});
