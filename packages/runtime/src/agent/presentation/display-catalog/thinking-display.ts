/**
 * Thinking-level labels and picker help of the display catalog:
 * the composer's thinking picker (`getThinkingVariants`). The base tables are
 * the English text `models/thinking-variants.ts` writes; every other language
 * is typed complete over their keys. Level ids stay the wire values; a level a
 * server declares outside this table keeps its id as its label (data).
 */

import { isRecord } from "../../../utils/unknown-record.js";
import {
  BASE_DISPLAY_LOCALE,
  isDisplayLocale,
  type DisplayLocale
} from "../../../utils/display-locale.js";

export const THINKING_LABELS_EN = {
  off: "Off",
  on: "On",
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
  auto: "Auto",
  fast: "Fast",
  deep: "Deep"
} as const;

export type ThinkingLabelKey = keyof typeof THINKING_LABELS_EN;

export const THINKING_HELP_EN = {
  on_off: "This model only switches thinking on or off.",
  levels: "One level turns thinking off; the others set how much the model thinks.",
  always_on: "This model always thinks; thinking cannot be turned off.",
  always_on_levels: "This model always thinks; the levels set how much.",
  instruct_only: "This model is instruct-only and does not support thinking mode.",
  unknown_support:
    "Thinking support is unknown for this model. Levels may only change prompt hints."
} as const;

export type ThinkingHelpKey = keyof typeof THINKING_HELP_EN;

interface ThinkingDisplayTable {
  labels: { readonly [K in ThinkingLabelKey]: string };
  help: { readonly [K in ThinkingHelpKey]: string };
}

const THINKING_DISPLAY: { readonly [L in DisplayLocale]: ThinkingDisplayTable } = {
  en: { labels: THINKING_LABELS_EN, help: THINKING_HELP_EN },
  de: {
    labels: {
      off: "Aus",
      on: "An",
      none: "Keins",
      minimal: "Minimal",
      low: "Niedrig",
      medium: "Mittel",
      high: "Hoch",
      xhigh: "Sehr hoch",
      max: "Maximal",
      auto: "Auto",
      fast: "Schnell",
      deep: "Gründlich"
    },
    help: {
      on_off: "Dieses Modell kann das Denken nur ein- oder ausschalten.",
      levels:
        "Eine Stufe schaltet das Denken ab; die anderen legen fest, wie viel das Modell denkt.",
      always_on: "Dieses Modell denkt immer; das Denken lässt sich nicht abschalten.",
      always_on_levels: "Dieses Modell denkt immer; die Stufen legen fest, wie viel.",
      instruct_only: "Dieses Modell ist ein reines Instruct-Modell und kann nicht denken.",
      unknown_support:
        "Ob dieses Modell denken kann, ist unbekannt. Die Stufen ändern eventuell nur Hinweise im Prompt."
    }
  },
  es: {
    labels: {
      off: "Desactivado",
      on: "Activado",
      none: "Ninguno",
      minimal: "Mínimo",
      low: "Bajo",
      medium: "Medio",
      high: "Alto",
      xhigh: "Muy alto",
      max: "Máximo",
      auto: "Auto",
      fast: "Rápido",
      deep: "Profundo"
    },
    help: {
      on_off: "Este modelo solo activa o desactiva el razonamiento.",
      levels: "Un nivel desactiva el razonamiento; los demás fijan cuánto razona el modelo.",
      always_on: "Este modelo siempre razona; el razonamiento no se puede desactivar.",
      always_on_levels: "Este modelo siempre razona; los niveles fijan cuánto.",
      instruct_only: "Este modelo es solo de instrucciones y no admite el modo de razonamiento.",
      unknown_support:
        "No se sabe si este modelo admite razonamiento. Los niveles quizá solo cambien indicaciones del prompt."
    }
  },
  fr: {
    labels: {
      off: "Désactivé",
      on: "Activé",
      none: "Aucun",
      minimal: "Minimal",
      low: "Faible",
      medium: "Moyen",
      high: "Élevé",
      xhigh: "Très élevé",
      max: "Maximum",
      auto: "Auto",
      fast: "Rapide",
      deep: "Approfondi"
    },
    help: {
      on_off: "Ce modèle ne fait qu’activer ou désactiver la réflexion.",
      levels:
        "Un niveau coupe la réflexion ; les autres règlent l’intensité de la réflexion du modèle.",
      always_on: "Ce modèle réfléchit toujours ; la réflexion ne peut pas être désactivée.",
      always_on_levels: "Ce modèle réfléchit toujours ; les niveaux en règlent l’intensité.",
      instruct_only:
        "Ce modèle est uniquement « instruct » et ne prend pas en charge la réflexion.",
      unknown_support:
        "On ne sait pas si ce modèle prend en charge la réflexion. Les niveaux ne modifient peut-être que des indications du prompt."
    }
  },
  "zh-Hans": {
    labels: {
      off: "关",
      on: "开",
      none: "无",
      minimal: "最低",
      low: "低",
      medium: "中",
      high: "高",
      xhigh: "超高",
      max: "最大",
      auto: "自动",
      fast: "快速",
      deep: "深入"
    },
    help: {
      on_off: "此模型只能开启或关闭思考。",
      levels: "其中一个等级关闭思考；其他等级决定模型思考的多少。",
      always_on: "此模型始终思考，无法关闭思考。",
      always_on_levels: "此模型始终思考；等级决定思考的多少。",
      instruct_only: "此模型仅为指令模型，不支持思考模式。",
      unknown_support: "尚不清楚此模型是否支持思考。等级可能只会改变提示词。"
    }
  },
  ja: {
    labels: {
      off: "オフ",
      on: "オン",
      none: "なし",
      minimal: "最小",
      low: "低",
      medium: "中",
      high: "高",
      xhigh: "最高",
      max: "最大",
      auto: "自動",
      fast: "高速",
      deep: "じっくり"
    },
    help: {
      on_off: "このモデルは思考のオン/オフのみ切り替えられます。",
      levels: "1 つのレベルで思考を止めます。ほかのレベルでモデルがどれだけ思考するかを決めます。",
      always_on: "このモデルは常に思考し、思考をオフにすることはできません。",
      always_on_levels: "このモデルは常に思考します。レベルで思考の量を決めます。",
      instruct_only: "このモデルは指示専用で、思考モードに対応していません。",
      unknown_support:
        "このモデルが思考に対応しているかは不明です。レベルはプロンプトのヒントを変えるだけの場合があります。"
    }
  }
};

/**
 * A `getThinkingVariants` result in the caller's UI language: each level label
 * that is a catalog label and the help text, where they still hold the base
 * text of their key.
 */
export function localizeThinkingVariants(result: unknown, locale: string): unknown {
  if (locale === BASE_DISPLAY_LOCALE || !isDisplayLocale(locale) || !isRecord(result)) {
    return result;
  }
  const table = THINKING_DISPLAY[locale];
  const levels = Array.isArray(result.levels)
    ? result.levels.map((level: unknown) => {
        if (!isRecord(level) || typeof level.labelKey !== "string") return level;
        const key = level.labelKey;
        if (!Object.hasOwn(THINKING_LABELS_EN, key)) return level;
        const typed = key as ThinkingLabelKey;
        return level.label === THINKING_LABELS_EN[typed]
          ? { ...level, label: table.labels[typed] }
          : level;
      })
    : result.levels;
  const helpKey = result.helpKey;
  const help =
    typeof helpKey === "string" &&
    Object.hasOwn(THINKING_HELP_EN, helpKey) &&
    result.helpText === THINKING_HELP_EN[helpKey as ThinkingHelpKey]
      ? { helpText: table.help[helpKey as ThinkingHelpKey] }
      : {};
  return { ...result, levels, ...help };
}
