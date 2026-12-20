---
title: Why your local model reads the whole chat again
description: On llama.cpp and LM Studio, one changed byte near the top of a prompt costs a full prefill. How an agent loses the KV cache without noticing, and the rules Mokun follows to keep it.
draft: true
source: docs/Local-LLM-Optimizations.md
---

If you run an agent against a local model, you have probably seen this: the first answers come quickly, and twenty minutes into a session every step starts with a long pause before the first token. The model didn't get slower. Your server is reading the whole conversation again, every turn.

On a laptop that is the largest cost there is. Generating text is fast enough on most machines. Prefill, reading the prompt before the first token, is what you wait for. A long coding session easily reaches 30,000 tokens or more, and reading that again on every step turns seconds into minutes.

## How the cache decides

llama.cpp, and LM Studio on top of it, keep the KV cache of the last request in a slot. When the next request comes in, the server compares it with what is in the slot, token by token, from the start. Everything up to the first difference is reused. Everything after it is computed again.

So the rule is simple: **the server only reuses the part of the prompt that has not changed since the last request, counted from the first token.** One different token near the top, and the rest of the conversation is new to the server.

For a chat app that is easy to get right: each new message is added at the end. An agent is harder, because one message from you starts many requests. Mokun reads a file, runs the tests, edits, runs them again. Each of those steps is a turn, and each turn sends the whole conversation. Anything that is not byte-identical between two turns is prefilled again on every one of them.

## Five ways an agent loses the cache

None of these look like a bug. Each looks like a reasonable feature.

1. **A tool list that follows the task.** Offering only the tools that fit the current request sounds tidy. But the tool definitions sit at the front of the prompt, so every change to the list changes the start of everything.
2. **Live facts in the system prompt.** The date and time, the current todo list, a reminder that changes per turn: put into the system prompt, each of them rewrites the top.
3. **Tidying old history.** Shortening an old tool result or dropping a duplicate read saves tokens on paper. If it touches a message the server has already seen, everything after that message is prefilled again.
4. **Side requests.** Agents also ask the model for small jobs: summarize this, look at why the loop is stuck. Sent as their own request with their own system prompt, such a job replaces the conversation in the slot. It starts cold, and the next real turn starts cold again.
5. **Switching settings mid-chat.** Turning thinking down for a short message changes the chat template's arguments, and with them the rendered prompt.

## What Mokun does instead

**The tool block stays the same.** Code mode sends its whole tool list on every turn, for every model; chat sends its fixed set. A tool that arrives later, from a connector the model loads, is added at the end of the list. The list only shrinks when the chat is compacted, which starts a new prefix anyway.

**Steering is written into history.** Reminders and run controls are chosen per turn, but once they are sent they become part of the conversation at the place where they were sent. They are never added to the end of one request only and dropped from the next.

**Context is added once.** Recalled memories, the project's conventions and its map go into history once and are updated by a delta, not served again near the top.

**Facts change at your next message, not in the system prompt.** The environment and the project's instructions sit in a baseline that stays the same within a stretch of conversation. When the date, the list of available skills or the working folder changes, Mokun adds a short notice to history at your next message.

**Old history is only ever changed forward.** When Mokun shortens tool output to save room, it shortens the new duplicate, not the copy the server has already read.

**Thinking stays as you set it** for the whole session.

**Side requests ride on the conversation.** This one is worth a closer look. On a server with one slot, a summary sent as its own request evicted the main conversation twice: the summary was cold, and the next turn was cold again. In one recorded session the helper that looks at stuck loops ran with `cache_n = 0`, nothing reused at all.

Now those jobs are sent as one more turn of the live conversation: the same system prompt, the same tool block, the same template arguments, with the whole job in the last message. The server only reads the job itself. Measured afterwards, the summary request reused 98.7% of its prompt (`cache_n = 30,019`, `prompt_n = 401`) and the loop helper 93.7%.

One detail is easy to miss: the tool block has to be sent along even though the side job must not call a tool. Qwen's chat template writes the tool definitions _before_ the system prompt, so a request without tools differs from the conversation after about three tokens. Mokun sends the tools with `tool_choice: "none"`, which forbids calls without changing a byte of the prompt, and treats a tool call written into the text as a failed reply.

## Keeping it that way

Rules like these break quietly. Someone adds a helpful line to the system prompt and nothing fails, the app just gets slower. So Mokun has a test that drives the real agent loop through every way it can steer the model and checks that the start of each request is, byte for byte, the start of the next one. A change that breaks the prefix fails before it ships.

## Check your own setup

llama.cpp reports two numbers with each answer: `prompt_n`, the tokens it had to read, and `cache_n`, the tokens it took from the cache. Mokun records both for every turn. When less than 30% of the prompt comes from the cache over at least four requests, it shows a warning.

The usual cause on the server side is more than one slot. llama-server splits the cache across `--parallel N` slots and hands requests out in turn, so two turns of the same conversation land in different slots and each starts from nothing. For a single conversation, serve with `--parallel 1`. If the model file sits on a network or external drive, add `--no-mmap` too: paging weights in over the network stalls prefill.

If you build agents yourself, the short version: decide what the start of your prompt is, and then never touch it. Everything new goes at the end.
