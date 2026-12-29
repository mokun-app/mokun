// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INITIAL_CHAT_STORE_VIEW } from "../application/chat-store-view.js";
import { ModelTriggerLayoutProvider } from "../features/chat/composer-profile.js";
import { DesignModelPicker } from "./design-model-picker.js";
import type { AppCommands } from "./use-app-commands.js";

afterEach(cleanup);

describe("DesignModelPicker", () => {
  it("shows the level designs run at and saves a pick for designs on that model", async () => {
    let level = "low";
    const command = vi.fn(async (_method: string, params: { mode: string }) => {
      level = params.mode;
      return { kind: "done", result: { success: true } };
    });
    const chatStore = {
      command,
      executeRaw: async () => ({
        kind: "ok",
        result: {
          controllable: true,
          levels: [
            { id: "low", label: "Low" },
            { id: "high", label: "High" }
          ],
          designLevelId: level
        }
      })
    };
    const commands = {
      settings: { activeModel: "harbour-7b", availableModels: ["harbour-7b"] },
      activeProvider: "opencodego",
      modelOptions: [{ provider: "opencodego", model: "harbour-7b" }],
      selectModel: vi.fn()
    } as unknown as AppCommands;
    render(
      <ModelTriggerLayoutProvider layout="field">
        <DesignModelPicker
          theme="light"
          chatStore={chatStore as never}
          view={INITIAL_CHAT_STORE_VIEW as never}
          commands={commands}
          openProviders={() => {}}
        />
      </ModelTriggerLayoutProvider>
    );
    fireEvent.click(await screen.findByText(/· Low$/));
    fireEvent.click(screen.getByRole("radio", { name: "High" }));

    await waitFor(() => expect(screen.getByText(/· High$/)).toBeTruthy());
    expect(command).toHaveBeenCalledWith("setChatThinkingMode", {
      mode: "high",
      designModel: "harbour-7b",
      provider: "opencodego"
    });
  });
});
