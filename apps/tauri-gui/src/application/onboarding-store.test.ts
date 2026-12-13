import { describe, expect, it, vi } from "vitest";
import {
  ONBOARDING_VERSION,
  onboardingDue,
  onboardingModeFor,
  onboardingRequestCount,
  persistOnboardingCompleted,
  readOnboardingCompletedVersion,
  requestOnboarding,
  subscribeOnboardingRequests
} from "./onboarding-store.js";
import type { StorageLike } from "./storage.js";

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

describe("onboarding presentation", () => {
  it("is due until the current version is stored", () => {
    const storage = memoryStorage();
    expect(readOnboardingCompletedVersion(storage)).toBe(0);
    expect(onboardingDue("auto", storage)).toBe(true);
    persistOnboardingCompleted(storage);
    expect(readOnboardingCompletedVersion(storage)).toBe(ONBOARDING_VERSION);
    expect(onboardingDue("auto", storage)).toBe(false);
  });

  it("force shows it again, off never shows it", () => {
    const storage = memoryStorage();
    persistOnboardingCompleted(storage);
    expect(onboardingDue("force", storage)).toBe(true);
    expect(onboardingDue("off", memoryStorage())).toBe(false);
  });

  it("reads the dev URL flag and the native launch flag", () => {
    expect(onboardingModeFor("", false)).toBe("auto");
    expect(onboardingModeFor("?onboarding=1", false)).toBe("force");
    expect(onboardingModeFor("?onboarding=0", false)).toBe("auto");
    expect(onboardingModeFor("", true)).toBe("force");
  });
});

describe("onboarding requests", () => {
  it("notifies subscribers and counts requests", () => {
    const listener = vi.fn();
    const stop = subscribeOnboardingRequests(listener);
    const before = onboardingRequestCount();
    requestOnboarding();
    expect(onboardingRequestCount()).toBe(before + 1);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    requestOnboarding();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
