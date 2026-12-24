import { describe, expect, it } from "vitest";

import { sanitizeFetchAuthHeaders } from "./web-fetch-auth.js";

describe("sanitizeFetchAuthHeaders", () => {
  it("forwards only the allowlisted headers", () => {
    const headers = sanitizeFetchAuthHeaders(
      {
        Authorization: "Bearer secret",
        Cookie: "a=1",
        "X-Api-Key": "k",
        "User-Agent": "evil",
        Host: "evil.example"
      },
      "fallback=cookie"
    );
    expect(headers).toEqual({
      authorization: "Bearer secret",
      cookie: "a=1",
      "x-api-key": "k"
    });
  });

  it("uses cookie arg when headers.cookie is absent", () => {
    expect(sanitizeFetchAuthHeaders({}, "sid=1")).toEqual({ cookie: "sid=1" });
  });
});
