// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Badge } from "./Badge.js";
import { Divider } from "./Divider.js";
import { EmptyState } from "./EmptyState.js";

describe("primitives", () => {
  it("renders empty copy, badges with tones, and hairlines", () => {
    render(
      <>
        <EmptyState mode="light">Nothing here</EmptyState>
        <Badge mode="dark" tone="success">
          Active
        </Badge>
        <Badge mode="dark">Plain</Badge>
        <Divider mode="light" />
      </>
    );
    expect(screen.getByText("Nothing here")).toBeDefined();
    expect(screen.getByText("Active")).toBeDefined();
    expect(screen.getByText("Plain")).toBeDefined();
  });
});
