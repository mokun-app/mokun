// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readStepDetail } from "../../domain/presentation-detail.js";
import { StepDetailBody } from "./StepDetailBody.js";

describe("a research row's findings", () => {
  it("lists them under their heading, after the sources", () => {
    const detail = readStepDetail({
      list: {
        records: [{ title: "Composting basics", url: "https://garden.example/compost" }],
        rawLabel: "Show raw output"
      },
      findings: ["A heap needs green and brown layers."]
    });
    render(
      <StepDetailBody
        mode="light"
        uiSize={12}
        body={{ detail, messageId: null, diffMessage: null, images: [] }}
        imageHost={null}
        fetchFull={null}
      />
    );
    const heading = screen.getByText("Key findings");
    expect(screen.getByText("A heap needs green and brown layers.")).toBeTruthy();
    expect(
      screen.getByText("Composting basics").compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    cleanup();
  });
});
