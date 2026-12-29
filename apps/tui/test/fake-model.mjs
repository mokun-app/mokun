// OpenAI-compatible stand-in for tests and demos: plays one scripted coding turn.
// `FAKE_SCRIPT=<file>` plays a story of its own instead: `{ model, context, title, steps }`, each
// step a `text` (sent in one piece, then open for `hold` ms) or a tool `call: [name, arguments]`,
// one per model request.
import { createServer } from "node:http";
import { appendFileSync, readFileSync } from "node:fs";

const port = Number(process.argv[2] ?? 18765);
const logFile = process.argv[3];
const story = process.env.FAKE_SCRIPT && JSON.parse(readFileSync(process.env.FAKE_SCRIPT, "utf8"));
const MODELS = story ? [story.model] : ["fake-coder", "fake-small"];

const answer = `## Done

I read the project and added **\`notes.txt\`**.

- first point
- second point with 日本語 and an emoji 🚀

\`\`\`ts
export const answer: number = 42;
\`\`\`

| file | change |
|---|---|
| notes.txt | new |
`;

const chunk = (delta, finish = null) =>
  `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: MODELS[0], choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pick(tools, ...names) {
  const offered = tools.map((tool) => tool.function?.name);
  return names.find((name) => offered.includes(name));
}

const call = (tools, name, args) => ({ call: [pick(tools, name), args] });

const QUESTIONS = [
  {
    id: "store",
    question: "Where should the notes be kept?",
    options: [
      { id: "file", label: "A text file", description: "Simple, versioned with the project." },
      { id: "db", label: "SQLite", description: "Queryable, needs a dependency." }
    ]
  },
  {
    id: "extras",
    question: "Which extras do you want?",
    multi_select: true,
    options: [{ label: "Tests" }, { label: "Docs" }, { label: "A changelog entry" }]
  }
];

const TODOS = [
  { content: "Read the project", status: "completed" },
  { content: "Ask a subagent to look around", status: "in_progress" },
  { content: "Summarise the findings", status: "pending" }
];

/** A thought with everything a model puts into one. */
const THOUGHT = `The harbour table lists two tides, and only one of them fits the ferry.

- **Early**: the water is low, so the ramp is too steep.
- *Late*: \`depth(18)\` says it works.

| tide | depth |
| --- | --- |
| early | 1.2 m |

    ramp = depth - keel

\`\`\`ts
const depth = (hour: number) => table[hour] ?? 0;
\`\`\`

So I compare both once more and look at what the crew wrote down about the wind that day.

`;

/** The other scripted turns, picked by a word in the request. */
function scene(messages, tools) {
  const users = messages.filter((m) => m.role === "user").map((m) => JSON.stringify(m.content));
  const tail = (word) => {
    const at = messages
      .map((m) => m.role === "user" && JSON.stringify(m.content).includes(word))
      .lastIndexOf(true);
    return messages.slice(at + 1).filter((m) => m.role === "tool").length;
  };
  if (users.some((text) => text.includes("INSPECT-SUB"))) {
    if (tail("INSPECT-SUB") === 0) {
      return { ...call(tools, "workspace_read", { path: "README.md" }), delay: 4000 };
    }
    return { text: "The project has one README with a short greeting.", delay: 6000 };
  }
  if (users.some((text) => /\baskme\b/.test(text))) {
    if (tail("askme") === 0) return call(tools, "request_user_input", { questions: QUESTIONS });
    return { text: "Thanks, I will go with that." };
  }
  if (users.some((text) => /\bponder\b/.test(text))) {
    return { think: THOUGHT, text: "It is the second tide." };
  }
  if (users.some((text) => /\bcrew\b/.test(text))) {
    const done = tail("crew");
    if (done === 0) return call(tools, "update_todo_list", { todos: TODOS });
    if (done === 1) {
      return call(tools, "spawn_subagent", {
        prompt: "INSPECT-SUB: read the README and report what the project is.",
        description: "Look around the project"
      });
    }
    return { text: "The subagent found a single README." };
  }
  return null;
}

function script(body) {
  const messages = body.messages ?? [];
  if (story) {
    if (!body.tools?.length) return { text: story.title };
    const done = messages.filter((m) => m.role === "tool").length;
    return story.steps[Math.min(done, story.steps.length - 1)];
  }
  // The harness adds its own user-role notes, so find the last one that asks for the demo.
  const lastUser = messages
    .map((m) => m.role === "user" && /\bdemo\b/.test(JSON.stringify(m.content)))
    .lastIndexOf(true);
  const done = messages.slice(lastUser + 1).filter((m) => m.role === "tool").length;
  const tools = body.tools ?? [];
  if (!tools.length) return { text: "Demo turn" };
  const other = scene(messages, tools);
  if (other) return other;
  if (lastUser < 0) return { text: "Hello from the fake model." };
  if (done === 0) {
    return { call: [pick(tools, "workspace_read"), { path: "README.md" }] };
  }
  if (done === 1) {
    return {
      call: [pick(tools, "workspace_create"), { path: "notes.txt", content: "one\ntwo\n" }]
    };
  }
  if (done === 2) {
    return {
      call: [pick(tools, "shell_exec"), { command: "curl -sS http://127.0.0.1:1/ || true" }]
    };
  }
  return { text: answer };
}

createServer((req, res) => {
  let raw = "";
  req.on("data", (part) => (raw += part));
  req.on("end", async () => {
    if (req.url.endsWith("/models")) {
      const loaded = story && { state: "loaded", loaded_context_length: story.context };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: MODELS.map((id) => ({ id, type: "llm", ...loaded })) }));
      return;
    }
    if (!req.url.endsWith("/chat/completions")) {
      res.statusCode = 404;
      res.end();
      return;
    }
    const body = JSON.parse(raw);
    if (logFile) {
      appendFileSync(
        logFile,
        `${JSON.stringify((body.tools ?? []).map((t) => t.function?.name))}\n`
      );
    }
    const step = script(body);
    if (step.delay) await pause(step.delay);
    if (logFile) {
      const roles = (body.messages ?? []).map((m) => m.role[0]).join("");
      appendFileSync(
        logFile,
        `stream=${body.stream} roles=${roles} -> ${step.call?.[0] ?? "text"}\n`
      );
    }
    const toolCall = step.call?.[0] && {
      id: `call_${Date.now()}`,
      type: "function",
      function: { name: step.call[0], arguments: JSON.stringify(step.call[1]) }
    };
    if (!body.stream) {
      await pause(300);
      const message = toolCall
        ? { role: "assistant", content: null, tool_calls: [toolCall] }
        : {
            role: "assistant",
            content: step.text ?? answer,
            ...(step.think ? { reasoning_content: step.think } : {})
          };
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          choices: [{ index: 0, message, finish_reason: toolCall ? "tool_calls" : "stop" }]
        })
      );
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (toolCall) {
      res.write(chunk({ role: "assistant", tool_calls: [{ index: 0, ...toolCall }] }));
      res.write(chunk({}, "tool_calls"));
    } else {
      for (const piece of (step.think ?? "").match(/[\s\S]{1,24}/g) ?? []) {
        res.write(chunk({ reasoning_content: piece }));
        await pause(8);
      }
      for (const piece of story ? [step.text] : (step.text ?? answer).match(/[\s\S]{1,8}/g)) {
        res.write(chunk({ content: piece }));
        await pause(8);
      }
      if (step.hold) await pause(step.hold);
      res.write(chunk({}, "stop"));
    }
    res.end("data: [DONE]\n\n");
  });
}).listen(port, "127.0.0.1", () => console.log(`fake model on ${port}`));
