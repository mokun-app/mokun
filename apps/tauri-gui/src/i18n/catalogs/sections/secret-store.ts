import type { SectionCatalogs } from "../section.js";

/** The one-time question about sealing keys under a local key, and its Settings row. */
const en = {
  title: "Encrypt your keys on this computer?",
  message:
    "Mokun found no system keyring. It can encrypt your API keys and sign-ins with a key kept on this computer, so they survive a restart. Otherwise they are forgotten when Mokun quits.",
  encrypt: "Encrypt on this computer",
  untilQuit: "Until Mokun quits",
  settingLabel: "Encrypt keys on this computer",
  envDecides: "Decided by the environment (MOKUN_SECRET_STORE).",
  saveFailed: "Could not save the choice: {{message}}",
  noStatus: "The runtime sent no secret-store status."
} as const;

export const secretStore: SectionCatalogs<typeof en> = {
  en,
  de: {
    title: "Zugangsdaten auf diesem Computer verschlüsseln?",
    message:
      "Mokun hat keinen Schlüsselbund des Systems gefunden. Deine API-Schlüssel und Anmeldungen lassen sich mit einem Schlüssel verschlüsseln, der auf diesem Computer liegt; dann überstehen sie einen Neustart. Sonst vergisst Mokun sie beim Beenden.",
    encrypt: "Auf diesem Computer verschlüsseln",
    untilQuit: "Bis zum Beenden",
    settingLabel: "Zugangsdaten auf diesem Computer verschlüsseln",
    envDecides: "Die Umgebung entscheidet (MOKUN_SECRET_STORE).",
    saveFailed: "Die Auswahl konnte nicht gespeichert werden: {{message}}",
    noStatus: "Die Runtime hat keinen Status des Zugangsdaten-Speichers gesendet."
  },
  es: {
    title: "¿Cifrar tus claves en este equipo?",
    message:
      "Mokun no encontró un llavero del sistema. Puede cifrar tus claves de API y tus inicios de sesión con una clave guardada en este equipo, así se conservan al reiniciar. Si no, se olvidan al cerrar Mokun.",
    encrypt: "Cifrar en este equipo",
    untilQuit: "Hasta cerrar Mokun",
    settingLabel: "Cifrar las claves en este equipo",
    envDecides: "Lo decide el entorno (MOKUN_SECRET_STORE).",
    saveFailed: "No se pudo guardar la elección: {{message}}",
    noStatus: "El runtime no envió el estado del almacén de claves."
  },
  fr: {
    title: "Chiffrer vos clés sur cet ordinateur ?",
    message:
      "Mokun n’a trouvé aucun trousseau système. Il peut chiffrer vos clés d’API et vos connexions avec une clé conservée sur cet ordinateur, afin qu’elles survivent à un redémarrage. Sinon, elles sont oubliées à la fermeture de Mokun.",
    encrypt: "Chiffrer sur cet ordinateur",
    untilQuit: "Jusqu’à la fermeture de Mokun",
    settingLabel: "Chiffrer les clés sur cet ordinateur",
    envDecides: "C’est l’environnement qui décide (MOKUN_SECRET_STORE).",
    saveFailed: "Impossible d’enregistrer le choix : {{message}}",
    noStatus: "Le runtime n’a envoyé aucun état du stockage des clés."
  },
  ja: {
    title: "このコンピュータでキーを暗号化しますか？",
    message:
      "システムのキーチェーンが見つかりませんでした。このコンピュータに保存した鍵で API キーやサインイン情報を暗号化すると、再起動後も残ります。暗号化しない場合、Mokun を終了すると消えます。",
    encrypt: "このコンピュータで暗号化",
    untilQuit: "終了するまで",
    settingLabel: "このコンピュータでキーを暗号化",
    envDecides: "環境で設定済み（MOKUN_SECRET_STORE）",
    saveFailed: "選択を保存できませんでした：{{message}}",
    noStatus: "ランタイムからキー保管の状態が届きませんでした。"
  },
  "zh-Hans": {
    title: "在这台电脑上加密你的密钥？",
    message:
      "Mokun 没有找到系统密钥环。它可以用保存在这台电脑上的密钥加密你的 API 密钥和登录信息，重启后依然保留；否则退出 Mokun 时会被清除。",
    encrypt: "在这台电脑上加密",
    untilQuit: "仅到退出 Mokun 为止",
    settingLabel: "在这台电脑上加密密钥",
    envDecides: "由环境决定（MOKUN_SECRET_STORE）",
    saveFailed: "无法保存选择：{{message}}",
    noStatus: "运行时没有返回密钥存储状态。"
  }
};
