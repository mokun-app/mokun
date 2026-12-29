import type { SectionCatalogs } from "../section.js";

/** The three steps the Design preview shows while a page is made. */
const en = {
  prepare: "Getting ready",
  build: "Building the page",
  change: "Changing the page",
  check: "Checking it",
  leave: "You can do something else. Mokun keeps working."
} as const;

export const designSteps: SectionCatalogs<typeof en> = {
  en,
  de: {
    prepare: "Vorbereitung",
    build: "Seite entsteht",
    change: "Seite wird geändert",
    check: "Wird geprüft",
    leave: "Du kannst etwas anderes machen. Mokun arbeitet weiter."
  },
  es: {
    prepare: "Preparando",
    build: "Creando la página",
    change: "Cambiando la página",
    check: "Comprobando",
    leave: "Puedes hacer otra cosa. Mokun sigue trabajando."
  },
  fr: {
    prepare: "Préparation",
    build: "Création de la page",
    change: "Modification de la page",
    check: "Vérification",
    leave: "Vous pouvez faire autre chose. Mokun continue de travailler."
  },
  "zh-Hans": {
    prepare: "正在准备",
    build: "正在制作页面",
    change: "正在修改页面",
    check: "正在检查",
    leave: "你可以先做别的事，Mokun 会继续工作。"
  },
  ja: {
    prepare: "準備中",
    build: "ページを作成中",
    change: "ページを変更中",
    check: "確認中",
    leave: "他の作業をしていても大丈夫です。Mokun は作業を続けます。"
  }
};
