// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { hasProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { EXPORT_CHIPS, ImportChooser } from "./ImportChooser.js";

describe("ImportChooser export guides", () => {
  it("gives every chip an icon and an https guide", () => {
    for (const chip of EXPORT_CHIPS) {
      expect(hasProviderIcon(chip.icon)).toBe(true);
      expect(chip.url).toMatch(/^https:\/\//);
    }
  });

  it("opens each chip's own guide", () => {
    const onOpenUrl = vi.fn();
    render(
      <ImportChooser
        mode="light"
        busy={false}
        error={null}
        canPick
        drop={null}
        onPaste={() => undefined}
        onPick={() => undefined}
        onDrop={() => undefined}
        onOpenUrl={onOpenUrl}
      />
    );
    for (const chip of EXPORT_CHIPS) {
      fireEvent.click(screen.getByLabelText(new RegExp(`^${chip.name}:`)));
      expect(onOpenUrl).toHaveBeenLastCalledWith(chip.url);
    }
    expect(onOpenUrl).toHaveBeenCalledTimes(EXPORT_CHIPS.length);
  });
});
