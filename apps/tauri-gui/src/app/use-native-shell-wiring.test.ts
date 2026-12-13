import { describe, expect, it, vi } from "vitest";
import { dismissingCommand, type NativeShellWiringInput } from "./use-native-shell-wiring.js";

function input(order: string[]): NativeShellWiringInput {
  return {
    setShell: () => order.push("dismiss"),
    createSession: async () => {
      order.push("create");
    },
    createIncognitoSession: async () => {
      order.push("incognito");
    },
    selectSurface: () => order.push("surface"),
    leaveDestination: () => order.push("leave")
  } as unknown as NativeShellWiringInput;
}

describe("dismissingCommand", () => {
  it.each([
    ["new-chat", ["dismiss", "leave", "create"]],
    ["new-incognito-chat", ["dismiss", "leave", "incognito"]],
    ["go-to-chat", ["dismiss", "leave"]],
    ["show-chat", ["dismiss", "leave", "surface"]]
  ] as const)("%s leaves an open destination page first", (command, expected) => {
    const order: string[] = [];
    expect(dismissingCommand(command, input(order))).toBe(true);
    expect(order).toEqual(expected);
  });

  it("does not leave a destination for commands that do not enter the chat", () => {
    const order: string[] = [];
    vi.stubGlobal("requestAnimationFrame", () => 0);
    dismissingCommand("show-code", input(order));
    vi.unstubAllGlobals();
    expect(order).not.toContain("leave");
  });
});
