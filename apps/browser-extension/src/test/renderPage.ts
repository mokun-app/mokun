import { act } from "@testing-library/react";
import type { Root } from "react-dom/client";
import { vi } from "vitest";
import { createChromeStub } from "./chromeStub";

// The pages mount themselves on import; the tests keep the roots to unmount them.
const roots = vi.hoisted(() => [] as Root[]);
vi.mock("react-dom/client", async (load) => {
  const actual = await load<typeof import("react-dom/client")>();
  return {
    createRoot: (container: Element) => {
      const root = actual.createRoot(container);
      roots.push(root);
      return root;
    }
  };
});

// The Chrome stub of a page: the service worker answers each runtime message through `answer`.
export function createPageWorld(answer: (message: { type: string }) => unknown) {
  const world = createChromeStub();
  const sendMessage = vi.fn(async (message: { type: string }) => answer(message));
  Object.assign(world.stub.runtime, {
    sendMessage,
    getManifest: () => ({ version: "9.9.9" })
  });
  vi.stubGlobal("chrome", world.stub);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
  return { ...world, sendMessage };
}

export async function openPage(load: () => Promise<unknown>, search = ""): Promise<void> {
  window.history.replaceState(null, "", `/page.html${search}`);
  document.body.innerHTML = '<div id="root"></div>';
  vi.resetModules();
  await act(async () => void (await load()));
}

export async function closePage(): Promise<void> {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  localStorage.clear();
  vi.unstubAllGlobals();
}
