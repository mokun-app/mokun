// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignMotionState } from "../../domain/design-motion.js";
import { DesignMotionBar } from "./DesignMotionBar.js";

const film: DesignMotionState = {
  duration: 12,
  scenes: [
    { id: "hook", at: 0 },
    { id: "reveal", at: 3.2 },
    { id: "outro", at: 9.5 }
  ],
  time: 3.2,
  playing: false
};

const bar = (motion: DesignMotionState, onGo = vi.fn()) =>
  render(<DesignMotionBar mode="light" motion={motion} onGo={onGo} />);

describe("DesignMotionBar", () => {
  it("shows the time against the length and names the scene to a screen reader", () => {
    bar(film);
    expect(screen.getByRole("group", { name: "Animation timeline" })).toBeTruthy();
    expect(screen.getByText("0:03.2")).toBeTruthy();
    expect(screen.getByText("0:12.0")).toBeTruthy();
    const slider = screen.getByRole("slider", { name: "Position in the animation" });
    expect(slider.getAttribute("aria-valuetext")).toBe("0:03.2 of 0:12.0, scene reveal");
    expect((slider as HTMLInputElement).value).toBe("3.2");
    expect(slider.getAttribute("max")).toBe("12");
  });

  it("plays a paused film and pauses a playing one", () => {
    const onGo = vi.fn();
    const view = bar(film, onGo);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(onGo).toHaveBeenLastCalledWith({ command: "play" });
    view.rerender(<DesignMotionBar mode="light" motion={{ ...film, playing: true }} onGo={onGo} />);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(onGo).toHaveBeenLastCalledWith({ command: "pause" });
  });

  it("seeks as the thumb is dragged, shows the drag, and follows the film again when it ends", () => {
    const onGo = vi.fn();
    const view = bar(film, onGo);
    const slider = screen.getByRole("slider") as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "7.5" } });
    expect(onGo).toHaveBeenLastCalledWith({ command: "seek", time: 7.5 });
    expect(screen.getByText("0:07.5")).toBeTruthy();
    // A report from before the seek landed does not pull the thumb back mid-drag.
    view.rerender(<DesignMotionBar mode="light" motion={{ ...film, time: 3.3 }} onGo={onGo} />);
    expect(slider.value).toBe("7.5");
    fireEvent.pointerUp(slider);
    expect(slider.value).toBe("3.3");
  });

  it("marks each scene, names it on hover and jumps to its start", () => {
    const onGo = vi.fn();
    bar(film, onGo);
    const mark = screen.getByRole("button", { name: "Go to scene reveal at 0:03.2" });
    expect(mark.getAttribute("title")).toBe("reveal · 0:03.2");
    fireEvent.click(mark);
    expect(onGo).toHaveBeenLastCalledWith({ command: "seek", time: 3.2 });
    expect(screen.getAllByRole("button", { name: /^Go to scene/ })).toHaveLength(3);
  });

  it("has no marks for a film without scenes", () => {
    bar({ ...film, scenes: [] });
    expect(screen.queryAllByRole("button", { name: /^Go to scene/ })).toHaveLength(0);
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("0:03.2 of 0:12.0");
  });

  it("draws a numbered mark per comment at its time and seeks and reports on a click", () => {
    const onGo = vi.fn();
    const onMark = vi.fn();
    const marks = [
      { id: "p1", n: 1, at: 0 },
      { id: "p2", n: 2, at: 6 }
    ];
    render(
      <DesignMotionBar mode="light" motion={film} onGo={onGo} marks={marks} onMark={onMark} />
    );
    const second = screen.getByRole("button", { name: "Go to comment 2 at 0:06.0" });
    expect(second.textContent).toBe("2");
    // Half the film: the centre of the range, whatever the thumb's width.
    expect(second.style.left).toBe("calc(50% + 0px)");
    expect(screen.getByRole("button", { name: "Go to comment 1 at 0:00.0" }).style.left).toBe(
      "calc(0% + 8px)"
    );
    fireEvent.click(second);
    expect(onGo).toHaveBeenLastCalledWith({ command: "seek", time: 6 });
    expect(onMark).toHaveBeenCalledWith(marks[1]);
  });

  it("keeps the marks off the range input so the thumb stays draggable", () => {
    render(
      <DesignMotionBar
        mode="light"
        motion={film}
        onGo={vi.fn()}
        marks={[{ id: "p1", n: 1, at: 3.2 }]}
      />
    );
    const slider = screen.getByRole("slider");
    const mark = screen.getByRole("button", { name: /^Go to comment/ });
    expect(slider.contains(mark)).toBe(false);
    expect(mark.parentElement?.style.pointerEvents).toBe("none");
    expect(mark.style.pointerEvents).toBe("auto");
  });
});
