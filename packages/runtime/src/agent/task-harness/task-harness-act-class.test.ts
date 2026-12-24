import { describe, expect, it } from "vitest";

import {
  classifyUserActClass,
  hasPastedFailureOutput,
  isImplementationActClass,
  unicodeWordRegExp
} from "./task-harness-act-class.js";
import { classifyChatTurnUserIntent } from "../orchestrator/answer-commit-policy.js";

describe("classifyUserActClass is structural (no word tables)", () => {
  it("gives the same class to the same request in any language", () => {
    const requests = [
      "the login is broken since yesterday, fix it",
      "Der Login ist seit gestern kaputt, bitte reparieren",
      "La connexion ne marche plus depuis hier, corrige-la",
      "ログインが昨日から壊れているので直して",
      "Логин сломан со вчерашнего дня, почини",
      "What do you think about this approach?",
      "このやり方についてどう思う？"
    ];
    for (const occupancy of ["existing", "sparse", "empty"] as const) {
      const classes = new Set(requests.map((text) => classifyUserActClass(text, occupancy)));
      expect(classes.size, occupancy).toBe(1);
    }
  });

  it("reads the tree, not the phrasing, for greenfield", () => {
    expect(classifyUserActClass("Build me a todo app", "empty")).toBe("greenfield_build");
    expect(classifyUserActClass("ToDo-Appを作って", "empty")).toBe("greenfield_build");
    expect(classifyUserActClass("Build me a todo app", "sparse")).toBe("bounded_act");
    expect(classifyUserActClass("Build me a todo app", "existing")).toBe("bounded_act");
    expect(classifyUserActClass("   ", "existing")).toBe("ask");
  });

  it("treats pasted failure output as a defect report wherever something exists", () => {
    const pasted = [
      "Das passiert beim Start:\nTypeError: Cannot read properties of undefined (reading 'map')\n    at render (src/App.tsx:42:13)",
      "起動するとこうなる：\nUncaught (in promise) Error: request failed",
      'Traceback (most recent call last):\n  File "app.py", line 3, in <module>',
      "npm start → Error: listen EADDRINUSE: address already in use :::3000",
      "src/cart.ts(12,5): error TS2339: Property 'total' does not exist",
      "beim Start:\nENOENT: no such file or directory, open 'config.json'",
      "{ errno: -13, code: 'EACCES', syscall: 'open' }",
      "Error [ERR_MODULE_NOT_FOUND]: Cannot find module './x.js'"
    ];
    for (const text of pasted) {
      expect(hasPastedFailureOutput(text), text).toBe(true);
      expect(classifyUserActClass(text, "existing")).toBe("bug_report");
      expect(classifyUserActClass(text, "empty")).toBe("greenfield_build");
    }
  });

  it("does not read prose about errors as pasted output", () => {
    for (const text of [
      "add error handling and show an error page when the server returns 500",
      "handle parse errors gracefully",
      "Zeige eine Fehlermeldung, wenn der Upload fehlschlägt",
      "make the editor report TypeScript errors inline",
      "Handle EACCES when writing the cache dir",
      "Retry on ECONNREFUSED and ETIMEDOUT with backoff"
    ]) {
      expect(hasPastedFailureOutput(text), text).toBe(false);
    }
  });
});

describe("act-class views", () => {
  it("lists the implementation classes", () => {
    expect(isImplementationActClass("bounded_act")).toBe(true);
    expect(isImplementationActClass("ask")).toBe(false);
    expect(isImplementationActClass("bug_report")).toBe(false);
  });

  it("derives the chat turn intent from the snapshot class only", () => {
    expect(classifyChatTurnUserIntent("ask")).toBe("ask");
    expect(classifyChatTurnUserIntent("bug_report")).toBe("act");
    expect(classifyChatTurnUserIntent()).toBe("act");
  });

  it("keeps the Unicode boundary helper for non-language patterns", () => {
    expect(unicodeWordRegExp(/\bmenü\b/i).test("Das Menü klemmt")).toBe(true);
  });
});
