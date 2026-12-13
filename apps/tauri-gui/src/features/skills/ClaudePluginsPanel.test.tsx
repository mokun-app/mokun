// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ClaudePluginsPanel } from "./ClaudePluginsPanel.js";

const SOURCE = { owner: "acme", repo: "kit", ref: "main", dir: "", commit: "abcdef1234" };

describe("ClaudePluginsPanel", () => {
  it("previews a GitHub plugin and installs it with the previewed digest", async () => {
    const installed: unknown[] = [];
    const call = vi.fn(async (method: string, params?: unknown) => {
      if (method === "listMokunPlugins") return { plugins: installed };
      if (method === "previewClaudePlugin") {
        return {
          success: true,
          preview: {
            name: "kit",
            digest: "d1",
            source: SOURCE,
            components: [{ kind: "skill", name: "lint" }],
            warnings: [{ code: "hooks_need_approval", message: "Approve the hooks first" }]
          }
        };
      }
      if (method === "installClaudePlugin") {
        installed.push({ name: "kit", source: SOURCE, active: true });
        return { success: true, params };
      }
      throw new Error(method);
    });
    render(<ClaudePluginsPanel mode="light" call={call} />);
    await waitFor(() => expect(call).toHaveBeenCalledWith("listMokunPlugins"));
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(
        true
      )
    );
    fireEvent.change(screen.getByLabelText("GitHub URL of a Claude Code plugin"), {
      target: { value: "https://github.com/acme/kit" }
    });
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(
        false
      )
    );
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(screen.getByText("Approve the hooks first")).toBeTruthy());
    expect(call).not.toHaveBeenCalledWith("installClaudePlugin", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Install plugin" }));
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith("installClaudePlugin", {
        url: "https://github.com/acme/kit",
        expectedDigest: "d1"
      })
    );
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Installed plugins" })).toBeTruthy()
    );
  });
});
