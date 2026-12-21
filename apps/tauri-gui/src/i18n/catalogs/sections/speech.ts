import type { SectionCatalogs } from "../section.js";

/**
 * Why read-aloud and talk mode did not start or ended, as plain sentences
 * (`application/speech/speech-copy.ts`). The talk screen's own copy lives in `talk`.
 */
const en = {
  failure: {
    microphoneDenied:
      "Microphone access was denied. Allow it in your system's privacy settings and try again.",
    noMicrophone:
      "No microphone was found. Connect one and try again. On Linux, also check that the GStreamer audio plugins are installed.",
    microphoneBusy: "The microphone could not be started. Another app may be using it.",
    captureUnsupported: "This build cannot use the microphone.",
    captureTimeout:
      "The microphone did not answer. Check that the system's audio components are installed and try again.",
    startFailed: "Talk mode could not start.",
    speechUnavailable: "The voices are not available right now.",
    recognitionUnavailable: "Speech recognition is not installed in this build.",
    tooManyStreams: "Too many voice conversations are open. Close one and try again.",
    noChat: "Open a chat to talk in.",
    connectionLost: "The voice connection was lost.",
    endedIdle: "Talk mode ended after a long silence.",
    endedOverflow: "The voice could not keep up, so talk mode ended.",
    endedUnexpected: "Talk mode ended unexpectedly.",
    readAloudFailed: "Reading aloud failed."
  },
  notice: {
    halfDuplex:
      "Echo cancellation does not work with this microphone, so Mokun does not listen while it speaks."
  },
  availability: {
    noNativeShell: "Talk mode needs the Mokun desktop app.",
    noConnection: "Mokun could not reach its speech service.",
    statusFailed: "Mokun could not reach its speech service.",
    noVoices: "The bundled voices are not installed in this build."
  },
  dictation: {
    title: "Dictation",
    stop: "Stop dictation",
    transcribing: "Transcribing…",
    noSpeech: "No speech was heard.",
    failed: "Dictation failed. Try again."
  }
} as const;

export const speech: SectionCatalogs<typeof en> = {
  en,
  de: {
    failure: {
      microphoneDenied:
        "Der Mikrofonzugriff wurde verweigert. Erlaube ihn in den Datenschutzeinstellungen deines Systems und versuche es erneut.",
      noMicrophone:
        "Es wurde kein Mikrofon gefunden. Schließe eines an und versuche es erneut. Prüfe unter Linux außerdem, ob die GStreamer-Audio-Plugins installiert sind.",
      microphoneBusy:
        "Das Mikrofon ließ sich nicht starten. Möglicherweise verwendet es gerade eine andere App.",
      captureUnsupported: "Diese Version kann das Mikrofon nicht verwenden.",
      captureTimeout:
        "Das Mikrofon hat nicht geantwortet. Prüfe, ob die Audiokomponenten des Systems installiert sind, und versuche es erneut.",
      startFailed: "Der Sprachmodus konnte nicht gestartet werden.",
      speechUnavailable: "Die Stimmen sind gerade nicht verfügbar.",
      recognitionUnavailable: "Die Spracherkennung ist in dieser Version nicht installiert.",
      tooManyStreams:
        "Es sind zu viele Sprachgespräche gleichzeitig geöffnet. Schließe eines und versuche es erneut.",
      noChat: "Öffne einen Chat, um zu sprechen.",
      connectionLost: "Die Sprachverbindung wurde unterbrochen.",
      endedIdle: "Der Sprachmodus wurde nach langer Stille beendet.",
      endedOverflow: "Die Stimme kam nicht hinterher, deshalb wurde der Sprachmodus beendet.",
      endedUnexpected: "Der Sprachmodus wurde unerwartet beendet.",
      readAloudFailed: "Das Vorlesen ist fehlgeschlagen."
    },
    notice: {
      halfDuplex:
        "Die Echounterdrückung funktioniert mit diesem Mikrofon nicht, deshalb hört Mokun beim Sprechen nicht gleichzeitig zu."
    },
    availability: {
      noNativeShell: "Der Sprachmodus braucht die Mokun-App für den Desktop.",
      noConnection: "Mokun konnte seinen Sprachdienst nicht erreichen.",
      statusFailed: "Mokun konnte seinen Sprachdienst nicht erreichen.",
      noVoices: "Die mitgelieferten Stimmen sind in dieser Version nicht installiert."
    },
    dictation: {
      title: "Diktat",
      stop: "Diktat beenden",
      transcribing: "Wird transkribiert…",
      noSpeech: "Es wurde keine Sprache erkannt.",
      failed: "Das Diktieren ist fehlgeschlagen. Versuche es erneut."
    }
  },
  es: {
    failure: {
      microphoneDenied:
        "Se denegó el acceso al micrófono. Permítelo en los ajustes de privacidad del sistema e inténtalo de nuevo.",
      noMicrophone:
        "No se encontró ningún micrófono. Conecta uno e inténtalo de nuevo. En Linux, comprueba también que los plugins de audio de GStreamer estén instalados.",
      microphoneBusy: "No se pudo iniciar el micrófono. Puede que otra app lo esté usando.",
      captureUnsupported: "Esta versión no puede usar el micrófono.",
      captureTimeout:
        "El micrófono no respondió. Comprueba que los componentes de audio del sistema estén instalados e inténtalo de nuevo.",
      startFailed: "No se pudo iniciar el modo de conversación.",
      speechUnavailable: "Las voces no están disponibles ahora mismo.",
      recognitionUnavailable: "El reconocimiento de voz no está instalado en esta versión.",
      tooManyStreams:
        "Hay demasiadas conversaciones por voz abiertas. Cierra una e inténtalo de nuevo.",
      noChat: "Abre un chat para conversar.",
      connectionLost: "Se perdió la conexión de voz.",
      endedIdle: "El modo de conversación terminó tras un largo silencio.",
      endedOverflow: "La voz no pudo seguir el ritmo, así que el modo de conversación terminó.",
      endedUnexpected: "El modo de conversación terminó inesperadamente.",
      readAloudFailed: "No se pudo leer en voz alta."
    },
    notice: {
      halfDuplex:
        "La cancelación de eco no funciona con este micrófono, así que Mokun no escucha mientras habla."
    },
    availability: {
      noNativeShell: "El modo de conversación necesita la app de escritorio de Mokun.",
      noConnection: "Mokun no pudo conectar con su servicio de voz.",
      statusFailed: "Mokun no pudo conectar con su servicio de voz.",
      noVoices: "Las voces incluidas no están instaladas en esta versión."
    },
    dictation: {
      title: "Dictado",
      stop: "Detener el dictado",
      transcribing: "Transcribiendo…",
      noSpeech: "No se oyó ninguna voz.",
      failed: "El dictado falló. Inténtalo de nuevo."
    }
  },
  fr: {
    failure: {
      microphoneDenied:
        "L’accès au micro a été refusé. Autorisez-le dans les paramètres de confidentialité du système, puis réessayez.",
      noMicrophone:
        "Aucun micro n’a été trouvé. Branchez-en un, puis réessayez. Sous Linux, vérifiez aussi que les plugins audio de GStreamer sont installés.",
      microphoneBusy: "Le micro n’a pas pu démarrer. Une autre application l’utilise peut-être.",
      captureUnsupported: "Cette version ne peut pas utiliser le micro.",
      captureTimeout:
        "Le micro n’a pas répondu. Vérifiez que les composants audio du système sont installés, puis réessayez.",
      startFailed: "Le mode conversation n’a pas pu démarrer.",
      speechUnavailable: "Les voix ne sont pas disponibles pour le moment.",
      recognitionUnavailable: "La reconnaissance vocale n’est pas installée dans cette version.",
      tooManyStreams: "Trop de conversations vocales sont ouvertes. Fermez-en une et réessayez.",
      noChat: "Ouvrez un chat pour parler.",
      connectionLost: "La connexion vocale a été interrompue.",
      endedIdle: "Le mode conversation s’est terminé après un long silence.",
      endedOverflow: "La voix n’a pas pu suivre ; le mode conversation s’est donc terminé.",
      endedUnexpected: "Le mode conversation s’est terminé de façon inattendue.",
      readAloudFailed: "La lecture à voix haute a échoué."
    },
    notice: {
      halfDuplex:
        "L’annulation d’écho ne fonctionne pas avec ce micro ; Mokun n’écoute donc pas pendant qu’il parle."
    },
    availability: {
      noNativeShell: "Le mode conversation nécessite l’application de bureau Mokun.",
      noConnection: "Mokun n’a pas pu joindre son service vocal.",
      statusFailed: "Mokun n’a pas pu joindre son service vocal.",
      noVoices: "Les voix fournies ne sont pas installées dans cette version."
    },
    dictation: {
      title: "Dictée",
      stop: "Arrêter la dictée",
      transcribing: "Transcription…",
      noSpeech: "Aucune parole n’a été entendue.",
      failed: "La dictée a échoué. Réessayez."
    }
  },
  "zh-Hans": {
    failure: {
      microphoneDenied: "麦克风访问被拒绝。请在系统隐私设置中允许后重试。",
      noMicrophone: "未找到麦克风。请连接后重试。在 Linux 上，还请确认已安装 GStreamer 音频插件。",
      microphoneBusy: "无法启动麦克风。可能有其他应用正在使用它。",
      captureUnsupported: "此版本无法使用麦克风。",
      captureTimeout: "麦克风没有响应。请确认已安装系统的音频组件后重试。",
      startFailed: "无法启动语音模式。",
      speechUnavailable: "语音暂时不可用。",
      recognitionUnavailable: "此版本未安装语音识别。",
      tooManyStreams: "打开的语音对话过多。请关闭一个后重试。",
      noChat: "请打开一个聊天后再说话。",
      connectionLost: "语音连接已断开。",
      endedIdle: "长时间无声后，语音模式已结束。",
      endedOverflow: "语音处理来不及跟上，语音模式已自动结束。",
      endedUnexpected: "语音模式意外结束。",
      readAloudFailed: "朗读失败。"
    },
    notice: {
      halfDuplex: "此麦克风不支持回声消除，因此 Mokun 在说话时不会聆听。"
    },
    availability: {
      noNativeShell: "语音模式需要 Mokun 桌面应用。",
      noConnection: "Mokun 无法连接到语音服务。",
      statusFailed: "Mokun 无法连接到语音服务。",
      noVoices: "此版本未安装随附的语音。"
    },
    dictation: {
      title: "听写",
      stop: "停止听写",
      transcribing: "正在转写…",
      noSpeech: "未检测到说话声音。",
      failed: "听写失败，请重试。"
    }
  },
  ja: {
    failure: {
      microphoneDenied:
        "マイクへのアクセスが拒否されました。システムのプライバシー設定で許可してから、もう一度お試しください。",
      noMicrophone:
        "マイクが見つかりません。接続してから、もう一度お試しください。Linux では、GStreamer のオーディオプラグインがインストールされているかも確認してください。",
      microphoneBusy: "マイクを開始できませんでした。ほかのアプリが使用している可能性があります。",
      captureUnsupported: "このビルドではマイクを使用できません。",
      captureTimeout:
        "マイクから応答がありません。システムのオーディオコンポーネントがインストールされているか確認して、もう一度お試しください。",
      startFailed: "会話モードを開始できませんでした。",
      speechUnavailable: "現在、音声を利用できません。",
      recognitionUnavailable: "音声認識はこのビルドにインストールされていません。",
      tooManyStreams: "音声会話が多すぎます。1 つ閉じてからもう一度お試しください。",
      noChat: "会話するチャットを開いてください。",
      connectionLost: "音声の接続が切断されました。",
      endedIdle: "長い無音のため、会話モードを終了しました。",
      endedOverflow: "音声が追いつかず、会話モードを終了しました。",
      endedUnexpected: "会話モードが予期せず終了しました。",
      readAloudFailed: "読み上げに失敗しました。"
    },
    notice: {
      halfDuplex:
        "このマイクではエコーキャンセルが機能しないため、Mokun は話している間は聞き取りません。"
    },
    availability: {
      noNativeShell: "会話モードには Mokun デスクトップアプリが必要です。",
      noConnection: "Mokun が音声サービスに接続できませんでした。",
      statusFailed: "Mokun が音声サービスに接続できませんでした。",
      noVoices: "同梱の音声はこのビルドにインストールされていません。"
    },
    dictation: {
      title: "音声入力",
      stop: "音声入力を停止",
      transcribing: "文字起こし中…",
      noSpeech: "音声が聞き取れませんでした。",
      failed: "音声入力に失敗しました。もう一度お試しください。"
    }
  }
};
