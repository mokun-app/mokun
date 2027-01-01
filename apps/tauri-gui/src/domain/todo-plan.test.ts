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
    expect(summarizeTodoPlan(open)).toMatchObject({
      statuses: ["completed", "in_progress", "pending"],
      completed: 1,
      total: 3,
      finished: false,
      currentText: "Review the draft",
      currentId: "b",
      nextText: "Publish"
    });
  });

  it("leaves a cancelled step out of the count", () => {
    expect(summarizeTodoPlan(done)).toMatchObject({
      counted: ["completed"],
      completed: 1,
      total: 1,
      finished: true
    });
    const dropped = done.map((todo) => ({ ...todo, status: "cancelled" as const }));
    expect(summarizeTodoPlan(dropped)).toMatchObject({ completed: 0, total: 2 });
  });

  it("keeps a finished plan finished and never revives its last step", () => {
    const three: TodoItemView[] = [
      { id: "a", content: "One", status: "completed" },
      { id: "b", content: "Two", status: "completed" },
      { id: "c", content: "Three", status: "completed" }
    ];
    expect(summarizeTodoPlan(three)).toMatchObject({
      statuses: ["completed", "completed", "completed"],
      completed: 3,
      finished: true,
      currentText: null
    });
  });

  it("shows an earlier submit's unfinished plan as unfinished, not as running", () => {
    const earlier = open.map((todo) => ({ ...todo, current: false }));
    expect(summarizeTodoPlan(earlier)).toMatchObject({
      statuses: ["completed", "pending", "pending"],
      finished: false,
      currentText: null,
      currentId: null
    });
  });

  it("is finished once every step settled", () => {
    expect(summarizeTodoPlan(done)).toMatchObject({ finished: true, currentText: null });
  });

  it("never calls an empty plan finished", () => {
    expect(summarizeTodoPlan([]).finished).toBe(false);
  });
});

describe("retiring a finished plan", () => {
  it("remembers only a finished plan at send time", () => {
    expect(signatureToRetire(open)).toBeNull();
    expect(signatureToRetire(done)).toBe(todoPlanSignature(done));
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
    const plan = summarizeTodoPlan(three);
    expect(planLineStep(plan, "c")).toEqual({ text: "Three", isNext: false });
  });

  it("names what follows the step the rail shows", () => {
    expect(planLineStep(summarizeTodoPlan(open), "b")).toEqual({
      text: "Publish",
      isNext: true
    });
  });
});
