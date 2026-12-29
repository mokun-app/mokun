import type { SectionCatalogs } from "../section.js";

/** The Design preview's and the Canvas's refine loop: undo / redo of a page, the quick edit of a selection with Mokun's tag on it, a picked image's controls and who made a version. */
const en = {
  job: {
    working: "Mokun is changing {{name}}…",
    changed: "Changed by Mokun",
    viewBefore: "View before"
  },
  image: {
    replace: "Replace",
    fit: "Picture fit",
    fill: "Fill",
    contain: "Fit",
    alt: "Alt text",
    altField: "Describe the picture for screen readers",
    unsupported: "Choose a PNG, JPEG, WebP, GIF or AVIF picture."
  },
  version: {
    byMokun: "Mokun · {{label}}",
    byYou: "You · {{what}}",
    kind: {
      edit: "Edit",
      restore: "Restored a version",
      copy: "Copy"
    }
  },
  history: {
    undo: "Undo",
    redo: "Redo",
    working: "Mokun is working — try again when it has finished"
  },
  quickEdit: {
    applying: "Applying…",
    applied: "Change applied.",
    sentToChat: "This needed a full answer, so it went to the chat."
  }
} as const;

export const designRefine: SectionCatalogs<typeof en> = {
  en,
  de: {
    job: {
      working: "Mokun ändert {{name}}…",
      changed: "Von Mokun geändert",
      viewBefore: "Vorher ansehen"
    },
    image: {
      replace: "Ersetzen",
      fit: "Bildanpassung",
      fill: "Füllen",
      contain: "Einpassen",
      alt: "Alternativtext",
      altField: "Beschreibe das Bild für Screenreader",
      unsupported: "Wähle ein Bild als PNG, JPEG, WebP, GIF oder AVIF."
    },
    version: {
      byMokun: "Mokun · {{label}}",
      byYou: "Du · {{what}}",
      kind: {
        edit: "Bearbeitung",
        restore: "Version wiederhergestellt",
        copy: "Kopie"
      }
    },
    history: {
      undo: "Rückgängig",
      redo: "Wiederholen",
      working: "Mokun arbeitet – versuche es noch einmal, wenn es fertig ist"
    },
    quickEdit: {
      applying: "Wird angewendet…",
      applied: "Änderung angewendet.",
      sentToChat: "Dafür war eine ausführliche Antwort nötig, deshalb ging es in den Chat."
    }
  },
  es: {
    job: {
      working: "Mokun está cambiando {{name}}…",
      changed: "Cambiado por Mokun",
      viewBefore: "Ver antes"
    },
    image: {
      replace: "Reemplazar",
      fit: "Ajuste de la imagen",
      fill: "Rellenar",
      contain: "Ajustar",
      alt: "Texto alternativo",
      altField: "Describe la imagen para lectores de pantalla",
      unsupported: "Elige una imagen PNG, JPEG, WebP, GIF o AVIF."
    },
    version: {
      byMokun: "Mokun · {{label}}",
      byYou: "Tú · {{what}}",
      kind: {
        edit: "Edición",
        restore: "Versión restaurada",
        copy: "Copia"
      }
    },
    history: {
      undo: "Deshacer",
      redo: "Rehacer",
      working: "Mokun está trabajando: inténtalo de nuevo cuando termine"
    },
    quickEdit: {
      applying: "Aplicando…",
      applied: "Cambio aplicado.",
      sentToChat: "Esto necesitaba una respuesta completa, así que se envió al chat."
    }
  },
  fr: {
    job: {
      working: "Mokun modifie {{name}}…",
      changed: "Modifié par Mokun",
      viewBefore: "Voir avant"
    },
    image: {
      replace: "Remplacer",
      fit: "Ajustement de l’image",
      fill: "Remplir",
      contain: "Ajuster",
      alt: "Texte alternatif",
      altField: "Décrivez l’image pour les lecteurs d’écran",
      unsupported: "Choisissez une image PNG, JPEG, WebP, GIF ou AVIF."
    },
    version: {
      byMokun: "Mokun · {{label}}",
      byYou: "Vous · {{what}}",
      kind: {
        edit: "Modification",
        restore: "Version restaurée",
        copy: "Copie"
      }
    },
    history: {
      undo: "Annuler",
      redo: "Rétablir",
      working: "Mokun travaille : réessayez quand il aura terminé"
    },
    quickEdit: {
      applying: "Application…",
      applied: "Modification appliquée.",
      sentToChat: "Cela demandait une réponse complète, la demande est donc partie dans le chat."
    }
  },
  "zh-Hans": {
    job: {
      working: "Mokun 正在修改{{name}}…",
      changed: "已由 Mokun 修改",
      viewBefore: "查看修改前"
    },
    image: {
      replace: "替换",
      fit: "图片适应方式",
      fill: "填充",
      contain: "适应",
      alt: "替代文本",
      altField: "为屏幕阅读器描述这张图片",
      unsupported: "请选择 PNG、JPEG、WebP、GIF 或 AVIF 图片。"
    },
    version: {
      byMokun: "Mokun · {{label}}",
      byYou: "你 · {{what}}",
      kind: {
        edit: "编辑",
        restore: "已还原版本",
        copy: "副本"
      }
    },
    history: {
      undo: "撤销",
      redo: "重做",
      working: "Mokun 正在工作——完成后再试"
    },
    quickEdit: {
      applying: "正在应用…",
      applied: "已应用修改。",
      sentToChat: "这需要完整回复，因此已发送到聊天。"
    }
  },
  ja: {
    job: {
      working: "Mokun が {{name}} を変更中…",
      changed: "Mokun が変更しました",
      viewBefore: "変更前を表示"
    },
    image: {
      replace: "置き換える",
      fit: "画像のフィット",
      fill: "いっぱいに表示",
      contain: "全体を表示",
      alt: "代替テキスト",
      altField: "スクリーンリーダー向けに画像を説明",
      unsupported: "PNG、JPEG、WebP、GIF、AVIF のいずれかの画像を選んでください。"
    },
    version: {
      byMokun: "Mokun · {{label}}",
      byYou: "自分 · {{what}}",
      kind: {
        edit: "編集",
        restore: "バージョンを復元",
        copy: "コピー"
      }
    },
    history: {
      undo: "元に戻す",
      redo: "やり直す",
      working: "Mokun が作業中です。終わってからもう一度お試しください"
    },
    quickEdit: {
      applying: "適用中…",
      applied: "変更を適用しました。",
      sentToChat: "詳しい回答が必要なため、チャットに送信しました。"
    }
  }
};
