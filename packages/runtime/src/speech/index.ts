export { createSpeechChunker, type SpeechChunk, type SpeechChunker } from "./speech-chunker.js";
export { speakableText } from "./speakable-text.js";
export {
  isChineseScript,
  routeSpeech,
  supertonicLanguage,
  SUPERTONIC_LANGUAGES,
  type SpeechRoute
} from "./speech-routing.js";
export { resolveSpeechModelDir, type SpeechModelId } from "./speech-model-paths.js";
export { createSpeechSynthesizer, type SpeechSynthesizerOptions } from "./speech-synthesizer.js";
export {
  SPEECH_ENGINE_IDS,
  type SpeechAudioChunk,
  type SpeechAvailability,
  type SpeechEngineId,
  type SpeechSynthesizer,
  type SynthesisOutcome,
  type SynthesisRequest
} from "./speech-types.js";
export {
  defaultSpeechVoice,
  findSpeechVoice,
  listSpeechVoices,
  resolveSpeechVoice,
  type SpeechVoiceGender,
  type SpeechVoiceInfo
} from "./speech-voices.js";
export { createSpeechHost, type SpeechHost, type SpeechHostOptions } from "./speech-host.js";
export { SpeechRefusal } from "./speech-stream-registry.js";
export { SPEECH_TERMS_VERSION, speechTermsAccepted } from "./speech-terms.js";
