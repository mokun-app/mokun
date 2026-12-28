---
title: A diagnostics file you can attach to a public issue
description: An AI agent's logs are full of what you asked it and which files it read. Mokun's diagnostics export keeps a short list of technical facts and drops everything else, instead of trying to clean it.
draft: true
source: packages/runtime/src/support/diagnostic-redaction.ts
---

When something goes wrong in an app, the developer asks for the logs. For most apps that is harmless. For an AI agent it isn't: its logs are full of the things you worked on. Which files it read, what the chat was called, the folder your client's invoices are in, the address of the page it opened. And Mokun's bug reports live on GitHub, where every issue is public.

So the diagnostics export had to be something you can attach to a public issue without reading it line by line first. It is still worth a look, and the app says so. But it should not depend on that look.

## Cleaning a log does not work

The usual approach is to take the log and remove what looks sensitive: email addresses, things shaped like API keys, your username in paths. That catches what has a shape. It cannot catch what has none. A project called `Brightwater Bakery`, a chat titled "Plan the spring menu", a sentence from a document quoted in an error message: no pattern tells those apart from harmless text. Every cleaner is a list of what someone thought of, and the leak is whatever they didn't.

## Keeping instead of removing

Mokun turns it around. The export starts from nothing and keeps only what is on a short list of technical facts. Per log line, that is:

- the timestamp, the process id and the module the line came from,
- words from a fixed vocabulary of status words: _started_, _failed_, _timeout_, _retry_, _connected_ and about 270 more that say nothing about what a chat was about,
- error codes and error class names, like `ENOENT`, `ERR_STREAM_PREMATURE_CLOSE` or `TypeError`,
- `key=value` fields whose value is a number, true or false, or a short identifier chosen by the code (a mode, a state, a provider type), and model ids.

Everything else is dropped. A run of words that isn't on the list becomes `…`. A field whose value is free text keeps its name and loses its value. A field whose name sounds like a secret (`key`, `token`, `password`) is left out completely. Lines that belong to an earlier line, like a stack trace or a child process's output, are counted, not kept.

## What that looks like

Here are four invented log lines, the way the app writes them:

```text
2026-12-19T09:14:02.118Z pid=4211 runtime [mcp:linear] connect failed ECONNREFUSED host=loopback attempt=2
2026-12-19T09:14:05.402Z pid=4211 runtime [tools] read failed for /Users/alice/Clients/Brightwater Bakery/Q3 invoices.xlsx ENOENT
2026-12-19T09:14:06.950Z pid=4211 runtime [agent] turn done model=qwen3.6-35b-a3b tokens=18234 cache_hit=0.97 title="Plan the bakery's spring menu"
2026-12-19T09:14:07.003Z pid=4211 runtime [provider] request failed status=401 key=sk-test-example url=https://api.example.com/v1 TypeError
    at fetchWithRetry (gateway.js:88:13)
```

And here is what the export makes of them. This is the real function's output, not a mockup:

```text
2026-12-19T09:14:02.118Z pid=4211 runtime [mcp] connect failed ECONNREFUSED host=loopback attempt=2
2026-12-19T09:14:05.402Z pid=4211 runtime [tools] read failed for … ENOENT
2026-12-19T09:14:06.950Z pid=4211 runtime [agent] turn done model=qwen3.6-35b-a3b tokens=18234 cache_hit=0.97 title=<omitted>
2026-12-19T09:14:07.003Z pid=4211 runtime [provider] request failed TypeError status=401 url=<omitted> (+1 lines omitted)
```

The path, the chat title and the address are gone, and so is the name of the connector after `mcp:`. The key isn't even mentioned. What a developer needs is still there: a connector could not reach a local server on its second try, a file was missing, a turn finished with 97% of its prompt from the cache, a request was refused with a 401.

## The rest of the file

The export is one zip with four files:

- `timeline.log`: the last 24 hours of log lines, cut down as above.
- `system.json`: the operating system and its version, CPU model and core count, memory, load, the runtime versions and Mokun's build id.
- `settings.json`: settings that are numbers or switches, the chosen provider type and model ids. An endpoint address becomes one word: whether it points at this machine, the local network or the internet. Anything else is counted as left out.
- `README.txt`: what is inside, what is not, and what to do if something still looks personal to you.

Nothing in it is fetched from a provider or the network.

Behind the allowlist sits one more safety net. Secret-shaped strings, credential headers, email addresses, and account names in home folder paths are replaced in every file, in case something on the list ever carries more than it should.

## The cost, and the rule

Some bugs are harder to read this way. A developer sometimes wishes the error message were still there in full. The rule for that case: a field joins the list only if it is technical, never to make one bug easier to read.

The tests hold the export to it. They feed it invented sensitive data — names, paths, prompts, and keys — and check that none of it comes out the other side.

To export one: on the Mac, **Help › Export Diagnostics…**; on Windows and Linux, **Settings › Advanced › About**. Then open `timeline.log` in any text editor and have a look before you share it. It should be boring.
