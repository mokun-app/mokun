import { describe, expect, it } from "vitest";
import {
  classifyBrowserConsoleMessage,
  isExceptionShapedConsoleText,
  partitionBrowserConsoleMessages,
  partitionInteractionConsoleErrors
} from "./browser-verify-console-policy.js";

describe("classifyBrowserConsoleMessage", () => {
  it("marks pointer-lock / fullscreen / autoplay as environment noise", () => {
    expect(
      classifyBrowserConsoleMessage(
        "The root document of this element is not valid for pointer lock."
      )
    ).toBe("environment");
    expect(classifyBrowserConsoleMessage("Fullscreen request denied")).toBe("environment");
    expect(
      classifyBrowserConsoleMessage("NotAllowedError: play() failed because user gesture")
    ).toBe("environment");
  });

  it("recognizes exception-shaped warnings that pages log after a catch", () => {
    expect(
      isExceptionShapedConsoleText(
        "scene stopped TypeError: Cannot read properties of null (reading 'baseX')"
      )
    ).toBe(true);
    expect(isExceptionShapedConsoleText("audio.tone is not a function")).toBe(true);
    expect(isExceptionShapedConsoleText("layout shifted")).toBe(false);
  });

  it("keeps real runtime errors fatal", () => {
    expect(classifyBrowserConsoleMessage("onHitPlayer is not defined")).toBe("fatal");
    expect(classifyBrowserConsoleMessage("TypeError: Cannot read properties of undefined")).toBe(
      "fatal"
    );
  });
});

describe("partitionBrowserConsoleMessages", () => {
  it("separates fatal bugs from headless environment noise", () => {
    const parted = partitionBrowserConsoleMessages([
      "The root document of this element is not valid for pointer lock.",
      "onHitPlayer is not defined",
      "Unhandled promise rejection: The root document of this element is not valid for pointer lock."
    ]);
    expect(parted.fatal).toEqual(["onHitPlayer is not defined"]);
    expect(parted.environment).toHaveLength(2);
  });

  it("keeps a failed-resource message fatal whatever route it names", () => {
    const parted = partitionBrowserConsoleMessages([
      "Failed to load resource: the server responded with a status of 404 (File not found) at http://127.0.0.1:1/api/session",
      "Failed to load resource: the server responded with a status of 500 (Internal Server Error)"
    ]);
    expect(parted.fatal).toHaveLength(2);
    expect(parted.environment).toHaveLength(0);
  });
});

describe("partitionInteractionConsoleErrors", () => {
  it("treats post-interaction fatals as a distinct set", () => {
    const parted = partitionInteractionConsoleErrors({
      fatalErrors: ["a", "b"],
      errorsBeforeInteraction: ["a"]
    });
    expect(parted.postInteraction).toEqual(["b"]);
  });
});

describe("partitionBrowserConsoleMessages browser notices", () => {
  it("reports a browser-raised notice as environment, never fatal", () => {
    const notice = "The policy directive 'x-demo' is ignored in a report-only policy.";
    const parted = partitionBrowserConsoleMessages([notice, "Boom in page code"], {
      browserNotices: new Set([notice])
    });
    expect(parted.environment).toEqual([notice]);
    expect(parted.fatal).toEqual(["Boom in page code"]);
  });
});
