import type { SectionCatalogs } from "../section.js";

/**
 * Talk mode's own copy: the being (`features/talk/TalkBeing.tsx`), the talk screen and its footer
 * (`features/talk/`), the composer's Speak button, the session divider and the consent dialog.
 * Why a session failed lives in `speech`.
 */
const en = {
  being: {
    idle: "Ready",
    listening: "Listening",
    thinking: "Thinking",
    speaking: "Speaking",
    interrupted: "Interrupted"
  },
  screen: {
    starting: "Starting…",
    connecting: "Connecting…",
    listening: "Listening",
    thinking: "Thinking it over",
    awaiting: "Waiting for your answer",
    speaking: "Speaking",
    interrupted: "Interrupted · listening",
    welcome: "I’m here. Just start talking.",
    youSaid: "You said: {{words}}",
    queued: "Your last words wait for the answer.",
    jump: "Jump to current sentence",
    interrupt: "Click to interrupt"
  },
  dock: {
    mute: "Mute microphone",
    unmute: "Unmute microphone",
    typeInstead: "Type instead",
    end: "End",
    synthetic: "Synthetic voice",
    speed: "Speaking speed",
    voice: "Voice for answers",
    automatic: "Automatic"
  },
  divider: {
    title: "Conversation · {{minutes}} min."
  },
  button: {
    label: "Speak",
    help: "Talk with Mokun out loud"
  },
  consent: {
    lead: "The voice is synthetic. Its speech models come with terms of use that apply when you use it.",
    readTerms: "Read terms",
    understood: "Understood"
  },
  voice: {
    multilingual: "Multilingual"
  }
} as const;

export const talk: SectionCatalogs<typeof en> = {
  en,
  de: {
    being: {
      idle: "Bereit",
      listening: "Hört zu",
      thinking: "Denkt nach",
      speaking: "Spricht",
      interrupted: "Unterbrochen"
    },
    screen: {
      starting: "Wird gestartet…",
      connecting: "Verbindung wird hergestellt…",
      listening: "Hört zu",
      thinking: "Denkt nach",
      awaiting: "Wartet auf deine Antwort",
      speaking: "Spricht",
      interrupted: "Unterbrochen · hört zu",
      welcome: "Ich höre zu – sprich einfach los.",
      youSaid: "Du hast gesagt: {{words}}",
      queued: "Dein letzter Satz wartet, bis die Antwort fertig ist.",
      jump: "Zum aktuellen Satz springen",
      interrupt: "Zum Unterbrechen klicken"
    },
    dock: {
      mute: "Mikrofon stummschalten",
      unmute: "Mikrofon einschalten",
      typeInstead: "Stattdessen tippen",
      end: "Beenden",
      synthetic: "Synthetische Stimme",
      speed: "Sprechtempo",
      voice: "Stimme für Antworten",
      automatic: "Automatisch"
    },
    divider: {
      title: "Gespräch · {{minutes}} Min."
    },
    button: {
      label: "Sprechen",
      help: "Mit Mokun sprechen"
    },
    consent: {
      lead: "Die Stimme ist synthetisch. Ihre Sprachmodelle haben Nutzungsbedingungen, die gelten, wenn du sie verwendest.",
      readTerms: "Bedingungen lesen",
      understood: "Verstanden"
    },
    voice: {
      multilingual: "Mehrsprachig"
    }
  },
  es: {
    being: {
      idle: "Listo",
      listening: "Escuchando",
      thinking: "Pensando",
      speaking: "Hablando",
      interrupted: "Interrumpido"
    },
    screen: {
      starting: "Iniciando…",
      connecting: "Conectando…",
      listening: "Escuchando",
      thinking: "Pensándolo",
      awaiting: "Esperando tu respuesta",
      speaking: "Hablando",
      interrupted: "Interrumpido · escuchando",
      welcome: "Aquí estoy, puedes empezar a hablar.",
      youSaid: "Dijiste: {{words}}",
      queued: "Lo que acabas de decir se procesará al terminar esta respuesta.",
      jump: "Ir a la frase actual",
      interrupt: "Haz clic para interrumpir"
    },
    dock: {
      mute: "Silenciar el micrófono",
      unmute: "Activar el micrófono",
      typeInstead: "Escribir en su lugar",
      end: "Terminar",
      synthetic: "Voz sintética",
      speed: "Velocidad de habla",
      voice: "Voz de las respuestas",
      automatic: "Automático"
    },
    divider: {
      title: "Conversación · {{minutes}} min."
    },
    button: {
      label: "Hablar",
      help: "Hablar con Mokun en voz alta"
    },
    consent: {
      lead: "La voz es sintética. Sus modelos de voz tienen condiciones de uso que se aplican cuando la utilizas.",
      readTerms: "Leer las condiciones",
      understood: "Entendido"
    },
    voice: {
      multilingual: "Multilingüe"
    }
  },
  fr: {
    being: {
      idle: "Prêt",
      listening: "À l’écoute",
      thinking: "Réfléchit",
      speaking: "Parle",
      interrupted: "Interrompu"
    },
    screen: {
      starting: "Démarrage…",
      connecting: "Connexion…",
      listening: "À l’écoute",
      thinking: "Réfléchit",
      awaiting: "En attente de votre réponse",
      speaking: "Parle",
      interrupted: "Interrompu · à l’écoute",
      welcome: "Je vous écoute, vous pouvez parler.",
      youSaid: "Vous avez dit : {{words}}",
      queued: "Ce que vous venez de dire sera traité dès la fin de cette réponse.",
      jump: "Aller à la phrase en cours",
      interrupt: "Cliquez pour interrompre"
    },
    dock: {
      mute: "Couper le micro",
      unmute: "Réactiver le micro",
      typeInstead: "Saisir à la place",
      end: "Terminer",
      synthetic: "Voix synthétique",
      speed: "Vitesse d’élocution",
      voice: "Voix des réponses",
      automatic: "Automatique"
    },
    divider: {
      title: "Conversation · {{minutes}} min"
    },
    button: {
      label: "Parler",
      help: "Parler à Mokun à voix haute"
    },
    consent: {
      lead: "La voix est synthétique. Ses modèles vocaux sont soumis à des conditions d’utilisation qui s’appliquent lorsque vous l’utilisez.",
      readTerms: "Lire les conditions",
      understood: "Compris"
    },
    voice: {
      multilingual: "Multilingue"
    }
  },
  "zh-Hans": {
    being: {
      idle: "就绪",
      listening: "正在聆听",
      thinking: "正在思考",
      speaking: "正在说话",
      interrupted: "已打断"
    },
    screen: {
      starting: "正在启动…",
      connecting: "正在连接…",
      listening: "正在聆听",
      thinking: "思考中",
      awaiting: "正在等待你的回答",
      speaking: "正在说话",
      interrupted: "已打断 · 正在聆听",
      welcome: "我在听，直接说就好。",
      youSaid: "你说的是：{{words}}",
      queued: "你刚才说的内容会在这条回答结束后处理。",
      jump: "跳到当前句子",
      interrupt: "点击以打断"
    },
    dock: {
      mute: "麦克风静音",
      unmute: "取消麦克风静音",
      typeInstead: "改为输入",
      end: "结束",
      synthetic: "合成语音",
      speed: "语速",
      voice: "回答语音",
      automatic: "自动"
    },
    divider: {
      title: "对话 · {{minutes}} 分钟"
    },
    button: {
      label: "说话",
      help: "与 Mokun 语音对话"
    },
    consent: {
      lead: "这是合成语音。使用时会适用随附语音模型的使用条款。",
      readTerms: "阅读条款",
      understood: "知道了"
    },
    voice: {
      multilingual: "多语言"
    }
  },
  ja: {
    being: {
      idle: "待機中",
      listening: "聞いています",
      thinking: "考え中",
      speaking: "話しています",
      interrupted: "中断しました"
    },
    screen: {
      starting: "起動中…",
      connecting: "接続中…",
      listening: "聞いています",
      thinking: "考え中",
      awaiting: "回答を待っています",
      speaking: "話しています",
      interrupted: "中断 · 聞いています",
      welcome: "準備できています。いつでも話しかけてください。",
      youSaid: "発言：{{words}}",
      queued: "直前の発言は、この回答が終わってから処理されます。",
      jump: "現在の文へ移動",
      interrupt: "クリックして中断"
    },
    dock: {
      mute: "マイクをミュート",
      unmute: "マイクのミュートを解除",
      typeInstead: "代わりに入力",
      end: "終了",
      synthetic: "合成音声",
      speed: "話す速さ",
      voice: "回答の音声",
      automatic: "自動"
    },
    divider: {
      title: "会話 · {{minutes}} 分"
    },
    button: {
      label: "話す",
      help: "Mokun と声で会話する"
    },
    consent: {
      lead: "これは合成音声です。使用すると、音声モデルの利用条件が適用されます。",
      readTerms: "利用条件を読む",
      understood: "了解"
    },
    voice: {
      multilingual: "多言語"
    }
  }
};
