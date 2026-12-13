import type { SectionCatalogs } from "../section.js";

/** The Design preview's transport bar for a motion page (play / pause, scrubber, scene marks). */
const en = {
  label: "Animation timeline",
  play: "Play",
  pause: "Pause",
  position: "Position in the animation",
  positionValue: "{{time}} of {{duration}}",
  positionScene: "{{time}} of {{duration}}, scene {{scene}}",
  scene: "Go to scene {{scene}} at {{time}}",
  sceneOf: "Scene {{current}} of {{total}} · {{time}}",
  comment: "Go to comment {{number}} at {{time}}"
} as const;

export const designMotion: SectionCatalogs<typeof en> = {
  en,
  de: {
    label: "Zeitleiste der Animation",
    play: "Abspielen",
    pause: "Pausieren",
    position: "Position in der Animation",
    positionValue: "{{time}} von {{duration}}",
    positionScene: "{{time}} von {{duration}}, Szene {{scene}}",
    scene: "Zu Szene {{scene}} bei {{time}} springen",
    sceneOf: "Szene {{current}} von {{total}} · {{time}}",
    comment: "Zu Kommentar {{number}} bei {{time}} springen"
  },
  es: {
    label: "Línea de tiempo de la animación",
    play: "Reproducir",
    pause: "Pausar",
    position: "Posición en la animación",
    positionValue: "{{time}} de {{duration}}",
    positionScene: "{{time}} de {{duration}}, escena {{scene}}",
    scene: "Ir a la escena {{scene}} en {{time}}",
    sceneOf: "Escena {{current}} de {{total}} · {{time}}",
    comment: "Ir al comentario {{number}} en {{time}}"
  },
  fr: {
    label: "Chronologie de l’animation",
    play: "Lire",
    pause: "Mettre en pause",
    position: "Position dans l’animation",
    positionValue: "{{time}} sur {{duration}}",
    positionScene: "{{time}} sur {{duration}}, scène {{scene}}",
    scene: "Aller à la scène {{scene}} à {{time}}",
    sceneOf: "Scène {{current}} sur {{total}} · {{time}}",
    comment: "Aller au commentaire {{number}} à {{time}}"
  },
  "zh-Hans": {
    label: "动画时间轴",
    play: "播放",
    pause: "暂停",
    position: "动画中的位置",
    positionValue: "{{time}} / {{duration}}",
    positionScene: "{{time}} / {{duration}}，场景 {{scene}}",
    scene: "跳到场景 {{scene}}（{{time}}）",
    sceneOf: "场景 {{current}} / {{total}} · {{time}}",
    comment: "跳到评论 {{number}}（{{time}}）"
  },
  ja: {
    label: "アニメーションのタイムライン",
    play: "再生",
    pause: "一時停止",
    position: "アニメーション内の位置",
    positionValue: "{{time}} / {{duration}}",
    positionScene: "{{time}} / {{duration}}、シーン {{scene}}",
    scene: "シーン {{scene}}（{{time}}）へ移動",
    sceneOf: "シーン {{current}} / {{total}} · {{time}}",
    comment: "コメント {{number}}（{{time}}）へ移動"
  }
};
