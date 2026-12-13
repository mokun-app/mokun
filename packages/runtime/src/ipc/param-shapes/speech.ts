import type { IpcSpeechMethods } from "../protocol/speech.js";
import type { ParamShapes } from "./types.js";

export const SPEECH_PARAM_SHAPES: ParamShapes<IpcSpeechMethods> = {
  speechStatus: { "locale?": "string" },
  speechAcceptTerms: { version: "int" },
  speechSetPreferences: { "voiceId?": "string", speed: "number" },
  speechSynthesize: {
    text: "string",
    "messageId?": "string",
    "lang?": "string",
    "voiceId?": "string",
    "output?": ["audio", "text"]
  },
  speechCancel: { streamId: "id" },
  talkStart: { locale: "string", output: ["audio", "text"] },
  talkStop: null,
  talkSubmit: { text: "string", locale: "string", "clientMessageId?": "string" },
  talkPlayback: { chunkId: "id" },
  talkInterrupt: null
};
