import { describe, expect, it } from "vitest";
import {
  planLineStep,
  signatureToRetire,
  summarizeTodoPlan,
  todoPlanSignature,
  visibleTodoPlan
} from "./todo-plan.js";
import type { TodoItemView } from "./todo.js";

const open: TodoItemView[] = [
  { id: "a", content: "- [x] 1. Write the draft", status: "completed" },
  { id: "b", content: "Review the draft", status: "in_progress" },
  { id: "c", content: "Publish", status: "pending" }
];
const done: TodoItemView[] = [
  { id: "a", content: "One", status: "completed" },
  { id: "b", content: "Two", status: "cancelled" }
];

describe("summarizeTodoPlan", () => {
  it("counts, names the current step and is not finished while work is open", () => {
    expect(summarizeTodoPlan(open, false)).toMatchObject({
      statuses: ["completed", "in_progress", "pending"],
      completed: 1,
      total: 3,
      finished: false,
      currentText: "Review the draft",
      currentId: "b",
      nextText: "Publish"
    });
  });

  it("keeps the last step in progress while the run still generates", () => {
    const summary = summarizeTodoPlan(done.slice(0, 1), true);
    expect(summary.finished).toBe(false);
    expect(summary.completed).toBe(0);
    expect(summary.currentText).toBe("One");
  });

  it("is finished once every step settled and the run is over", () => {
    expect(summarizeTodoPlan(done, false)).toMatchObject({ finished: true, currentText: null });
  });

  it("never calls an empty plan finished", () => {
    expect(summarizeTodoPlan([], false).finished).toBe(false);
  });
});

describe("retiring a finished plan", () => {
  it("remembers only a finished plan at send time", () => {
    expect(signatureToRetire(open, false)).toBeNull();
    expect(signatureToRetire(done, true)).toBeNull();
    expect(signatureToRetire(done, false)).toBe(todoPlanSignature(done));
  });

  it("hides the plan that was retired and shows a changed one", () => {
    const retired = todoPlanSignature(done);
    expect(visibleTodoPlan(done, retired)).toEqual([]);
    expect(
      visibleTodoPlan([...done, { id: "c", content: "More", status: "pending" }], retired)
    ).toHaveLength(3);
    expect(visibleTodoPlan(done, null)).toBe(done);
  });
});

describe("planLineStep", () => {
  const three: TodoItemView[] = [
    { id: "a", content: "One", status: "completed" },
    { id: "b", content: "Two", status: "completed" },
    { id: "c", content: "Three", status: "in_progress" }
  ];

  it("names the last step itself when the rail shows it and nothing follows", () => {
    const plan = summarizeTodoPlan(three, true);
    expect(planLineStep(plan, "c")).toEqual({ text: "Three", isNext: false });
  });

  it("names what follows the step the rail shows", () => {
    expect(planLineStep(summarizeTodoPlan(open, true), "b")).toEqual({
      text: "Publish",
      isNext: true
    });
  });

  it("names the last step while the run goes on after every step settled", () => {
    const settled = three.map((todo) => ({ ...todo, status: "completed" as const }));
    const plan = summarizeTodoPlan(settled, true);
    expect(planLineStep(plan, null)).toEqual({ text: "Three", isNext: false });
    expect(planLineStep(plan, "c")).toEqual({ text: "Three", isNext: false });
  });
});
