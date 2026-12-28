---
title: No word lists: one agent for every language
description: Agents guess a lot from what you type. The quick way is a list of English keywords, and it quietly makes the product worse in every other language. What Mokun does instead.
draft: true
source: packages/runtime/src/utils/text-segmentation.ts
---

An agent makes small guesses about your message all the time. Is this a bug report, so it should reproduce the problem before it edits? Did you ask it to keep going until everything is done? Is it a question that wants an answer, not a change to your files?

The quick way to answer those is a list of words. Something like `/\b(bug|broken|crash|fix)\b/`, and the agent switches into bug mode. It works in the demo. Then someone adds the German words, because they speak German. And a user who writes Japanese gets a different product, one that never switches into bug mode, without anyone having decided that.

Mokun has a rule against this: **no tables of natural-language words, on your text or on the model's.** Not as the main mechanism, and not as a fast path for English and German either. A fast path that only exists for two languages already makes Mokun behave differently per language.

## Three places a decision may come from

If not from words, then from where? Every guess in Mokun's agent loop has to come from one of three sources.

**Structure.** A lot can be read without reading any words. Is the folder empty, or is there a project in it? Did you paste a compiler error or a stack trace? What did the last tool call return, which items on the todo list are still open, is the agent waiting for your answer, does your message end in a question mark? None of these depend on the language you write in.

**What the model says.** The model understands your message in every language it was trained on, so it can declare what it understood. Mokun gives it fields to do that: a tool to say whether this run should end in an answer or in a change to the files, and fields in the work plan for what done means. The harness then holds the model to its own declaration.

**A semantic hint.** For the few things that do need the meaning of your words, Mokun compares your message with a small set of labeled examples using EmbeddingGemma 2, a small embedding model that ships with the app and runs on your machine.

## The hint, and its limits

A plain similarity score isn't enough here: with this model, even unrelated sentences score around 0.6 against each other. So each view has two sets of examples, the thing it looks for ("keep going until all of it is done") and things it must not confuse it with: plain chat, thanks, a request to polish something. Your message has to be closer to the first set than to the second by a margin of 0.04. The margin is the real gate; the floor score of 0.35 is only a backstop.

One detail matters a lot: the model is asymmetric. Examples are embedded as documents, your message as a query. Embedding both as documents lowers every score without any error to tell you.

The numbers come from calibration runs in 14 languages. Requests to keep going until done scored 0.796 to 0.863 against their examples, 0.101 to 0.188 ahead of the plain-chat ones. Not everything lands: the French "Ça plante et le texte est illisible" ("it crashes and the text is unreadable") came in 0.006 _below_ its plain-chat neighbors. Which is why the result is a hint and not a verdict. When the hint is unsure, nothing changes: the agent goes by what structure says, and does the work.

## Counting without characters

Rules like "ignore messages shorter than 18 characters, they are greetings" hide the same bias in a number. Count `.length` and 这个函数是做什么的？ ("what does this function do?") is 10 characters, so it never reached a view its English equivalent reaches. Neither did 全部終わるまで続けて ("keep going until it's all done") or the Korean 이 함수는 뭐 하는 거야?

Mokun counts lengths in Latin-equivalent units instead: about what the same content would cost in Latin letters.

| Characters                                     | Counts as |
| ---------------------------------------------- | --------: |
| ASCII                                          |         1 |
| Chinese, Japanese, Korean                      |         3 |
| Thai, Lao, Khmer, Devanagari and other Brahmic |         2 |
| Any other letter (accented Latin, Cyrillic, …) |      1.25 |

The same floor now means the same amount of request in every script. The Chinese, Japanese, and Korean requests above pass it. Short acknowledgments still land where their English equivalents do: ちょっと待って scores the same as "wait a moment please". In a check of 27 short acknowledgments in seven non-Latin scripts, 25 changed no view either way.

## Words without spaces

The same goes for splitting text into words. `\w` doesn't match ü. Splitting on spaces turns a whole Chinese or Thai sentence into one word. Mokun splits words, sentences and characters with the ICU segmenter built into the JavaScript runtime (`Intl.Segmenter`), which knows where words end in scripts written without spaces. Search terms then need two characters in those scripts, because most Chinese and Japanese content words are two characters long, and three everywhere else.

## What is still allowed

Not every string match is a word list. Mokun freely matches things that are the same in every language: file paths, URLs, identifiers, tool names, numbers and units, punctuation, slash commands. `src/app.ts` and `/compact` look the same whether you write English or Japanese around them.

The rule is not about being pure. It is about not shipping a better product to the people who write English, just because the quick fix was written in English.
