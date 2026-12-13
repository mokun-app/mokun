import { describe, expect, it } from "vitest";

import { submitTopicOf } from "./submit-topic.js";

describe("submit topic", () => {
  it("reads act class, deliverable family and web intent — never the words", () => {
    expect(submitTopicOf({ actClass: "bug_report", webIntent: "research" })).toBe("bug");
    expect(
      submitTopicOf({ actClass: "bounded_act", webIntent: "none", deliverableFamily: "dashboard" })
    ).toBe("data");
    expect(
      submitTopicOf({ actClass: "bounded_act", webIntent: "none", deliverableFamily: "tracker" })
    ).toBe("plan");
    expect(submitTopicOf({ actClass: "ask", webIntent: "collection" })).toBe("research");
    expect(submitTopicOf({ actClass: "ask", webIntent: "none" })).toBe("explain");
    expect(submitTopicOf({ actClass: "greenfield_build", webIntent: "none" })).toBeUndefined();
  });
});
