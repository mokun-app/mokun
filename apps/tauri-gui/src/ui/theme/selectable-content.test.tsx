// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { dismissToast, showToast } from "../../application/toast-store.js";
import { ComposerErrorNotices } from "../../features/chat/ComposerDockNotices.js";
import { MessageRows } from "../../features/chat/MessageRows.js";
import { MemoryRow } from "../../features/memory/MemoryViewRows.js";
import { SettingsNote } from "../../features/settings/settings-controls.js";
import { NoticeCard } from "../../features/interactions/NoticeCard.js";
import { ToastHost } from "../primitives/ToastHost.js";

/** The shell is unselectable; text people copy must sit in an opted-in region. */
const COPYABLE = '[data-selectable], [data-role="markdown"], [role="alert"], pre, code';

function expectCopyable(text: string): void {
  expect(screen.getByText(text).closest(COPYABLE)).not.toBeNull();
}

afterEach(() => act(() => dismissToast()));

describe("copyable text sits in a selectable region", () => {
  it("toast", () => {
    render(<ToastHost mode="light" />);
    act(() => showToast("Could not save", { isError: false }));
    expectCopyable("Could not save");
  });

  it("notice card", () => {
    render(
      <NoticeCard mode="light" tone="danger" role="alert">
        Provider refused the key
      </NoticeCard>
    );
    expectCopyable("Provider refused the key");
  });

  it("composer error row", () => {
    render(
      <ComposerErrorNotices
        mode="light"
        errors={[
          {
            id: "e1",
            source: { glyph: "warning", label: "Model" },
            message: "Context window exceeded",
            onDismiss: () => undefined
          }
        ]}
      />
    );
    expectCopyable("Context window exceeded");
  });

  it("user message", () => {
    render(
      <MessageRows
        mode="light"
        messages={[{ order: 1, createdAt: 0, id: "u1", role: "user", text: "Rename the file" }]}
      />
    );
    expectCopyable("Rename the file");
  });

  it("memory entry", () => {
    render(
      <ul>
        <MemoryRow
          mode="light"
          entry={{
            id: "m1",
            topic: "style",
            content: "Prefers tabs over spaces",
            createdAt: 0,
            tags: []
          }}
          open={false}
          stacked={false}
          isDeleting={false}
          onToggle={() => undefined}
          onEdit={() => undefined}
          onDelete={() => undefined}
        />
      </ul>
    );
    expectCopyable("Prefers tabs over spaces");
  });

  it("settings value", () => {
    render(<SettingsNote mode="light">Endpoint http://localhost:8080/v1</SettingsNote>);
    expectCopyable("Endpoint http://localhost:8080/v1");
  });
});
