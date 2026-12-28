---
title: How it all began
description: Why I built Mokun, what I got wrong along the way, the first week after going live, and what comes next.
date: 2026-12-22
author: Nikias
---

Twenty minutes into a coding session with a local model, every step started with a long pause. The first answers came quickly, then my Mac just sat there before every token. I thought my model was too slow for real work. It wasn't. The tool I used made the server read the whole conversation again, on every single step, and I didn't even know that could happen.

That pause is more or less why Mokun exists.

## Local AI, the slow way

I've been a huge local and sovereign AI enthusiast since early 2023. It started with image models: Stable Diffusion 1.5, then XL, then FLUX. Then I used Cursor a lot, back in the day with Gemini 2.5, Sonnet and Opus 3.5, to build another project, [plaku](https://plaku.app), and I was fascinated by what LLMs could do for coding.

After discovering [r/LocalLLaMA](https://www.reddit.com/r/LocalLLaMA/) I tried Qwen2.5-Coder and the Mistral coding models to build software at home, on my own hardware. How awesome would it be not to pay a monthly fee for that? But the technology simply wasn't there yet. LM Studio's chat, Roo Code and the other early harnesses that let you use local models weren't nearly as far as they are now. Prefill on my Mac was slow, generation wasn't fast either, and I kind of gave up on the idea for the moment.

Then better and better Qwen models came out, and the coding harnesses improved too. I used OpenCode and newer versions of Roo Code, but something still didn't feel right. Configuring OpenCode was tedious, and in Roo Code the KV cache broke over and over again. That was the pause I mentioned earlier — I just didn't know it yet.

With Qwen 3.5 and more specialized harnesses for local models like little coder and pi, I thought: why not take the good ideas from all of them and "just" build my own, one that fixes all my problems? Looking back, that was pretty naive. But I had plenty of ideas and the passion to go for it.

## A maze of rules

The idea was simple. Local models are unreliable by nature, so the harness should take some of the heavy lifting off them and help wherever it can, so the model can perform at its best.

It started as a terminal app. I soon realized that a terminal app that looks good and feels smooth is way harder to make than a normal app with a window, where you have much more freedom. So it became a desktop app.

After many iterations I had to accept that I had built a maze of conflicting rules. I ran whatever scenario came to mind, and every time the model failed, another rule got added. Each of those rules made sense on its own. Together they were a mess.

A typical one: to notice that you're reporting a bug, look for words like "bug", "broken", or "crash". Works great in the demo. Then you add the German words, because you speak German. And someone who writes in Japanese gets a different app, one that never notices their bug report, without anyone ever deciding that.

So I gave myself new rules:

- **Don't fix the single case, fix the class of problem behind it.** For the example above that means no word lists at all. Mokun decides from things that look the same in every language: the files on disk, what a tool returned, whether your message ends in a question mark. It lets the model say what it understood. And for the few things that really need the meaning of your words, it uses a small embedding model that runs on your machine, calibrated in 14 languages.
- **The harness has to help the model, not stand in its way.**
- **Check that the work is really done.** When the model says it's finished, the harness looks at the checks it actually ran. This one got softened along the way, because it held up too many tasks over test failures that came from the environment and not from the model's work.

The KV cache got the same treatment. The server only reuses the part of the prompt that hasn't changed since the last request, counted from the very first token. Change one token near the top, and everything after it is read again. So Mokun never touches the start of a conversation, and new things only go at the end. Even small side jobs, like summarizing a long chat, are sent as one more turn of the same conversation. Measured afterwards, the summary took 98.7% of its prompt from the cache instead of starting cold. There's also a test that fails as soon as a change breaks this, because these bugs don't crash anything. The app just gets slower.

## More than a coding agent

After a while I thought, why not build a whole AI workspace? A chat mode, a design mode, and an interface as polished and well-crafted as the ones from the big players.

All the providers built in and easy to use. Connectors (MCP servers) where you don't have to fiddle with one big `mcp.json` file: you just paste the snippet or the install command and it works, and you can switch off every single tool. The same for skills. I wanted Mokun to work with every skill out there, including the ones made specifically for Claude, so it got a compatibility layer for them. And a memory system that works automatically in my projects so I didn't have to fiddle with external tools like Obsidian.

I also wanted the app to have a strong look of its own. I like coffee a lot, so a coffee mug became the mascot and its warm tone the base of the whole design.

## Going live

After more than half a year of work it was finally time to put everything out there: get the Mac app signed, publish the iPhone app and the Chrome extension, and make an Android app as well.

The core idea stayed the same the whole time: an app that's a pleasure to use and has everything you'd expect from an AI app today, but tested with evals on local hardware, so I knew my ambitions actually held up. The go-to app for local AI enthusiasts, and also for people who just want to use different models with their own API keys.

## The first week

Version 1.0.0 went out on December 15. By December 21 it was at 1.5.0 — ten releases in seven days. A few things from that week:

- The browser extension made it into the Chrome Web Store, so Mokun can work in your own Chrome, Edge, or Brave, with the sign-ins you already have.
- Importing from ChatGPT and Claude now reads their current exports in full, and Gemini, Open WebUI, and LibreChat followed.
- Two security gaps got closed, and so did a few ways crafted text could freeze the app.
- A redesigned onboarding flow, tidier settings, and a calmer view of what the agent is doing.
- Connectors install in one step and keep their keys in the system keychain instead of a plain text file.
- Mokun knows its own settings now and can explain them.

As I'm writing this, the next one is on its way. In 1.6.0 a new chat sends 33 tools instead of more than 50, so a local model has a lot less to read before its first answer, and web search finally works reliably.

## What's next

A lot is already on the roadmap. The Android app is the furthest along: an early version is already built. After that come deeper automations that start from outside, like a webhook, a new GitHub issue, or a message, plus A2A, so other agents can hand work to Mokun and vice versa, and computer use, so Mokun can work in your other desktop apps and not just in the browser. The whole list is on the [roadmap](https://mokun.app/roadmap.html).

## Tell me what breaks

If you try Mokun, tell me what doesn't work. An issue on [GitHub](https://github.com/mokun-app/mokun/issues) is the best way. That's also why the diagnostics export (**Help › Export Diagnostics…** on the Mac) keeps only a short list of technical facts and drops everything else: you can attach it to a public issue without reading it line by line first.
