import type { SectionCatalogs } from "../section.js";

/**
 * Answer style and "About you" — the one pair of cards the first-run
 * onboarding (steps 4 and 5) and Settings › Personalization share. The sample
 * answer is assembled from the pieces under `preview` so every language
 * previews the same answer in its own words.
 */
const en = {
  styleCard: "Answer style",
  length: {
    label: "Length",
    brief: "Brief",
    balanced: "Balanced",
    thorough: "Thorough"
  },
  tone: {
    label: "Tone",
    playful: "Playful",
    warm: "Warm",
    neutral: "Neutral"
  },
  structure: {
    label: "Headings and lists",
    detail: "Structure longer answers"
  },
  emoji: {
    label: "Emoji",
    detail: "Allow emoji in answers"
  },
  language: {
    label: "Language",
    auto: "Follow my language"
  },
  preview: {
    label: "Preview",
    languageAuto: "Replies come in the language you write in.",
    languageNamed: "Replies come in {{language}}.",
    question: "What can I cook tonight with eggs, pasta and a bit of cheese?",
    emoji: { playful: "🍝", warm: "✨" },
    opener: {
      playful: "Good news: you already have dinner, you just don't know it yet. ",
      warm: "That's a lovely little combination — here's an easy idea. "
    },
    closer: { playful: "Buon appetito." },
    brief:
      "Make a quick carbonara: cook the pasta, whisk the eggs with grated cheese, stir it into the hot pasta off the heat and add plenty of black pepper.",
    balanced:
      "Make a simple carbonara.\n\nCook the pasta and keep a cup of the cooking water. Whisk two eggs with a handful of grated cheese.\n\nTake the pan off the heat, toss the hot pasta with the egg mix and a splash of the water until it turns creamy, then finish with black pepper.",
    thorough:
      "A quick carbonara, ready in about 15 minutes.\n\n### Ingredients\n- 200 g pasta\n- 2 eggs and a handful of grated cheese\n- Black pepper, and salt for the water\n\n### Steps\n- Cook the pasta in salted water and keep a cup of the cooking water.\n- Whisk the eggs with the cheese.\n- Off the heat, toss the hot pasta with the egg mix and a splash of water until creamy.\n\n### Tips\n- Keep the pan off the heat, or the eggs will scramble.\n- Got bacon or mushrooms? Fry them first and toss them in.",
    thoroughPlain:
      "A quick carbonara, ready in about 15 minutes. You need 200 g of pasta, two eggs, a handful of grated cheese, black pepper and salt for the water.\n\nCook the pasta in salted water and keep a cup of the cooking water. Whisk the eggs with the cheese, then take the pan off the heat and toss the hot pasta with the egg mix and a splash of water until it turns creamy.\n\nKeep the pan off the heat, or the eggs will scramble. If you have bacon or mushrooms, fry them first and toss them in."
  },
  aboutCard: "About you",
  preferredName: {
    label: "What should Mokun call you?",
    placeholder: "Your first name"
  },
  aboutUser: {
    label: "What should Mokun know about you?",
    placeholder:
      "e.g. I’m a product designer in Heidelberg. I mostly build web prototypes in React and write in German and English."
  },
  instructions: {
    label: "How should Mokun respond?",
    placeholder: "e.g. Skip the preamble. Show code before explaining it. Ask before big refactors."
  },
  counter: "{{used}} / {{limit}}",
  chips: {
    insert: "Add “{{text}}”",
    role: { label: "+ My role", line: "I work as " },
    tools: { label: "+ Tools I use", line: "The tools I use most: " },
    languages: { label: "+ Languages", line: "I write in " },
    skipPreamble: { label: "+ No preamble", line: "Skip the preamble." },
    codeFirst: { label: "+ Code first", line: "Show code before explaining it." },
    askFirst: { label: "+ Ask first", line: "Ask before big refactors." }
  },
  memory: {
    label: "Remember things from chats",
    detail: "Mokun keeps short notes it can reuse. You can see and delete every one in {{where}}."
  },
  privacy: "Stored on {{device}}. With a cloud model it is sent along with your messages.",
  unsupported: "This version of the Mokun runtime does not support personalization yet.",
  loadFailed: "Your settings could not be loaded.",
  saveFailed: "Your change could not be saved."
} as const;

export const personalization: SectionCatalogs<typeof en> = {
  en,
  de: {
    styleCard: "Antwortstil",
    length: {
      label: "Länge",
      brief: "Kurz",
      balanced: "Ausgewogen",
      thorough: "Ausführlich"
    },
    tone: {
      label: "Ton",
      playful: "Verspielt",
      warm: "Herzlich",
      neutral: "Sachlich"
    },
    structure: {
      label: "Überschriften und Listen",
      detail: "Längere Antworten gliedern"
    },
    emoji: {
      label: "Emoji",
      detail: "Emoji in Antworten erlauben"
    },
    language: {
      label: "Sprache",
      auto: "Meiner Sprache folgen"
    },
    preview: {
      label: "Vorschau",
      languageAuto: "Antworten kommen in der Sprache, in der du schreibst.",
      languageNamed: "Antworten kommen auf {{language}}.",
      question: "Was kann ich heute Abend mit Eiern, Nudeln und etwas Käse kochen?",
      emoji: { playful: "🍝", warm: "✨" },
      opener: {
        playful: "Gute Nachricht: Das Abendessen steht schon, du weißt es nur noch nicht. ",
        warm: "Eine schöne kleine Kombination – hier ist eine einfache Idee. "
      },
      closer: { playful: "Buon appetito." },
      brief:
        "Mache eine schnelle Carbonara: Koche die Nudeln, verquirle die Eier mit geriebenem Käse, rühre die Mischung abseits der Herdplatte unter die heißen Nudeln und gib reichlich schwarzen Pfeffer dazu.",
      balanced:
        "Mache eine einfache Carbonara.\n\nKoche die Nudeln und hebe eine Tasse Kochwasser auf. Verquirle zwei Eier mit einer Handvoll geriebenem Käse.\n\nNimm die Pfanne vom Herd, vermenge die heißen Nudeln mit der Eiermischung und einem Schuss Kochwasser, bis es cremig wird, und runde alles mit schwarzem Pfeffer ab.",
      thorough:
        "Eine schnelle Carbonara, in etwa 15 Minuten fertig.\n\n### Zutaten\n- 200 g Nudeln\n- 2 Eier und eine Handvoll geriebener Käse\n- Schwarzer Pfeffer und Salz für das Wasser\n\n### Schritte\n- Koche die Nudeln in Salzwasser und hebe eine Tasse Kochwasser auf.\n- Verquirle die Eier mit dem Käse.\n- Vermenge die heißen Nudeln abseits vom Herd mit der Eiermischung und einem Schuss Wasser, bis es cremig ist.\n\n### Tipps\n- Lass die Pfanne vom Herd, sonst stocken die Eier.\n- Du hast Speck oder Pilze? Brate sie zuerst an und gib sie dazu.",
      thoroughPlain:
        "Eine schnelle Carbonara, in etwa 15 Minuten fertig. Du brauchst 200 g Nudeln, zwei Eier, eine Handvoll geriebenen Käse, schwarzen Pfeffer und Salz für das Wasser.\n\nKoche die Nudeln in Salzwasser und hebe eine Tasse Kochwasser auf. Verquirle die Eier mit dem Käse, nimm dann die Pfanne vom Herd und vermenge die heißen Nudeln mit der Eiermischung und einem Schuss Wasser, bis es cremig wird.\n\nLass die Pfanne vom Herd, sonst stocken die Eier. Hast du Speck oder Pilze, brate sie zuerst an und gib sie dazu."
    },
    aboutCard: "Über dich",
    preferredName: {
      label: "Wie soll Mokun dich nennen?",
      placeholder: "Dein Vorname"
    },
    aboutUser: {
      label: "Was soll Mokun über dich wissen?",
      placeholder:
        "z. B. Ich arbeite in Heidelberg im Produktdesign. Ich baue vor allem Web-Prototypen in React und schreibe auf Deutsch und Englisch."
    },
    instructions: {
      label: "Wie soll Mokun antworten?",
      placeholder:
        "z. B. Komm ohne Vorrede zum Punkt. Zeig Code, bevor du ihn erklärst. Frag nach, bevor du groß umbaust."
    },
    counter: "{{used}} / {{limit}}",
    chips: {
      insert: "„{{text}}“ hinzufügen",
      role: { label: "+ Meine Rolle", line: "Ich arbeite als " },
      tools: { label: "+ Meine Tools", line: "Die Tools, die ich am meisten nutze: " },
      languages: { label: "+ Sprachen", line: "Ich schreibe auf " },
      skipPreamble: { label: "+ Ohne Vorrede", line: "Komm ohne Vorrede zum Punkt." },
      codeFirst: { label: "+ Erst Code", line: "Zeig Code, bevor du ihn erklärst." },
      askFirst: { label: "+ Erst fragen", line: "Frag nach, bevor du groß umbaust." }
    },
    memory: {
      label: "Erinnerungen aus Chats behalten",
      detail:
        "Mokun hält kurze Notizen fest, die es wiederverwenden kann. Du siehst und löschst jede einzelne unter {{where}}."
    },
    privacy:
      "Gespeichert auf {{device}}. Mit einem Cloud-Modell wird es zusammen mit deinen Nachrichten gesendet.",
    unsupported: "Diese Version der Mokun-Runtime unterstützt Personalisierung noch nicht.",
    loadFailed: "Deine Einstellungen konnten nicht geladen werden.",
    saveFailed: "Deine Änderung konnte nicht gespeichert werden."
  },
  es: {
    styleCard: "Estilo de respuesta",
    length: {
      label: "Extensión",
      brief: "Breve",
      balanced: "Equilibrada",
      thorough: "Detallada"
    },
    tone: {
      label: "Tono",
      playful: "Desenfadado",
      warm: "Cercano",
      neutral: "Neutro"
    },
    structure: {
      label: "Títulos y listas",
      detail: "Estructurar las respuestas largas"
    },
    emoji: {
      label: "Emojis",
      detail: "Permitir emojis en las respuestas"
    },
    language: {
      label: "Idioma",
      auto: "Seguir mi idioma"
    },
    preview: {
      label: "Vista previa",
      languageAuto: "Las respuestas llegan en el idioma en que escribes.",
      languageNamed: "Las respuestas llegan en {{language}}.",
      question: "¿Qué puedo cocinar esta noche con huevos, pasta y un poco de queso?",
      emoji: { playful: "🍝", warm: "✨" },
      opener: {
        playful: "Buenas noticias: ya tienes la cena, solo que todavía no lo sabes. ",
        warm: "Qué buena combinación: aquí tienes una idea sencilla. "
      },
      closer: { playful: "Buon appetito." },
      brief:
        "Prepara una carbonara rápida: cuece la pasta, bate los huevos con queso rallado, mézclalo con la pasta caliente fuera del fuego y añade mucha pimienta negra.",
      balanced:
        "Prepara una carbonara sencilla.\n\nCuece la pasta y reserva una taza del agua de cocción. Bate dos huevos con un puñado de queso rallado.\n\nRetira la sartén del fuego, mezcla la pasta caliente con los huevos y un chorrito del agua hasta que quede cremosa, y termina con pimienta negra.",
      thorough:
        "Una carbonara rápida, lista en unos 15 minutos.\n\n### Ingredientes\n- 200 g de pasta\n- 2 huevos y un puñado de queso rallado\n- Pimienta negra y sal para el agua\n\n### Pasos\n- Cuece la pasta en agua con sal y reserva una taza del agua de cocción.\n- Bate los huevos con el queso.\n- Fuera del fuego, mezcla la pasta caliente con los huevos y un chorrito de agua hasta que quede cremosa.\n\n### Consejos\n- Mantén la sartén fuera del fuego o los huevos se cuajarán.\n- ¿Tienes beicon o champiñones? Fríelos antes y añádelos.",
      thoroughPlain:
        "Una carbonara rápida, lista en unos 15 minutos. Necesitas 200 g de pasta, dos huevos, un puñado de queso rallado, pimienta negra y sal para el agua.\n\nCuece la pasta en agua con sal y reserva una taza del agua de cocción. Bate los huevos con el queso, retira la sartén del fuego y mezcla la pasta caliente con los huevos y un chorrito de agua hasta que quede cremosa.\n\nMantén la sartén fuera del fuego o los huevos se cuajarán. Si tienes beicon o champiñones, fríelos antes y añádelos."
    },
    aboutCard: "Sobre ti",
    preferredName: {
      label: "¿Cómo debería llamarte Mokun?",
      placeholder: "p. ej., Álex"
    },
    aboutUser: {
      label: "¿Qué debería saber Mokun sobre ti?",
      placeholder:
        "p. ej. Trabajo en diseño de producto en Heidelberg. Sobre todo creo prototipos web en React y escribo en alemán e inglés."
    },
    instructions: {
      label: "¿Cómo debería responder Mokun?",
      placeholder:
        "p. ej. Ve directo al grano. Muestra el código antes de explicarlo. Pregunta antes de hacer refactorizaciones grandes."
    },
    counter: "{{used}} / {{limit}}",
    chips: {
      insert: "Añadir «{{text}}»",
      role: { label: "+ Mi puesto", line: "Trabajo como " },
      tools: { label: "+ Mis herramientas", line: "Las herramientas que más uso: " },
      languages: { label: "+ Idiomas", line: "Escribo en " },
      skipPreamble: { label: "+ Sin rodeos", line: "Ve directo al grano." },
      codeFirst: { label: "+ Primero el código", line: "Muestra el código antes de explicarlo." },
      askFirst: {
        label: "+ Preguntar antes",
        line: "Pregunta antes de hacer refactorizaciones grandes."
      }
    },
    memory: {
      label: "Recordar cosas de los chats",
      detail:
        "Mokun guarda notas breves que puede reutilizar. Puedes ver y borrar cada una en {{where}}."
    },
    privacy: "Se guarda en {{device}}. Con un modelo en la nube se envía junto con tus mensajes.",
    unsupported: "Esta versión del runtime de Mokun todavía no admite la personalización.",
    loadFailed: "No se pudieron cargar tus ajustes.",
    saveFailed: "No se pudo guardar tu cambio."
  },
  fr: {
    styleCard: "Style de réponse",
    length: {
      label: "Longueur",
      brief: "Courte",
      balanced: "Équilibrée",
      thorough: "Détaillée"
    },
    tone: {
      label: "Ton",
      playful: "Enjoué",
      warm: "Chaleureux",
      neutral: "Neutre"
    },
    structure: {
      label: "Titres et listes",
      detail: "Structurer les réponses longues"
    },
    emoji: {
      label: "Emojis",
      detail: "Autoriser les emojis dans les réponses"
    },
    language: {
      label: "Langue",
      auto: "Suivre ma langue"
    },
    preview: {
      label: "Aperçu",
      languageAuto: "Les réponses sont rédigées dans la langue de votre message.",
      languageNamed: "Les réponses sont rédigées en {{language}}.",
      question: "Que puis-je cuisiner ce soir avec des œufs, des pâtes et un peu de fromage ?",
      emoji: { playful: "🍝", warm: "✨" },
      opener: {
        playful:
          "Bonne nouvelle : le dîner est déjà prêt, vous ne le savez simplement pas encore. ",
        warm: "Quelle jolie petite combinaison : voici une idée simple. "
      },
      closer: { playful: "Buon appetito." },
      brief:
        "Préparez une carbonara express : faites cuire les pâtes, fouettez les œufs avec du fromage râpé, versez le tout sur les pâtes chaudes hors du feu et ajoutez beaucoup de poivre noir.",
      balanced:
        "Préparez une carbonara simple.\n\nFaites cuire les pâtes et gardez une tasse d’eau de cuisson. Fouettez deux œufs avec une poignée de fromage râpé.\n\nRetirez la poêle du feu, mélangez les pâtes chaudes avec les œufs et un peu d’eau de cuisson jusqu’à obtenir une texture crémeuse, puis terminez avec du poivre noir.",
      thorough:
        "Une carbonara express, prête en 15 minutes environ.\n\n### Ingrédients\n- 200 g de pâtes\n- 2 œufs et une poignée de fromage râpé\n- Poivre noir et sel pour l’eau\n\n### Étapes\n- Faites cuire les pâtes dans de l’eau salée et gardez une tasse d’eau de cuisson.\n- Fouettez les œufs avec le fromage.\n- Hors du feu, mélangez les pâtes chaudes avec les œufs et un peu d’eau jusqu’à obtenir une texture crémeuse.\n\n### Astuces\n- Gardez la poêle hors du feu, sinon les œufs vont brouiller.\n- Du lard ou des champignons ? Faites-les revenir d’abord et ajoutez-les.",
      thoroughPlain:
        "Une carbonara express, prête en 15 minutes environ. Il vous faut 200 g de pâtes, deux œufs, une poignée de fromage râpé, du poivre noir et du sel pour l’eau.\n\nFaites cuire les pâtes dans de l’eau salée et gardez une tasse d’eau de cuisson. Fouettez les œufs avec le fromage, retirez ensuite la poêle du feu et mélangez les pâtes chaudes avec les œufs et un peu d’eau jusqu’à obtenir une texture crémeuse.\n\nGardez la poêle hors du feu, sinon les œufs vont brouiller. Si vous avez du lard ou des champignons, faites-les revenir d’abord et ajoutez-les."
    },
    aboutCard: "À propos de vous",
    preferredName: {
      label: "Comment Mokun doit-il vous appeler ?",
      placeholder: "par ex. Alex"
    },
    aboutUser: {
      label: "Que doit savoir Mokun sur vous ?",
      placeholder:
        "p. ex. Je suis designer produit à Heidelberg. Je crée surtout des prototypes web en React et j’écris en allemand et en anglais."
    },
    instructions: {
      label: "Comment Mokun doit-il répondre ?",
      placeholder:
        "p. ex. Allez droit au but. Montrez le code avant de l’expliquer. Demandez avant les gros remaniements."
    },
    counter: "{{used}} / {{limit}}",
    chips: {
      insert: "Ajouter « {{text}} »",
      role: { label: "+ Mon rôle", line: "Je travaille comme " },
      tools: { label: "+ Mes outils", line: "Les outils que j’utilise le plus : " },
      languages: { label: "+ Langues", line: "J’écris en " },
      skipPreamble: { label: "+ Sans préambule", line: "Allez droit au but." },
      codeFirst: { label: "+ Code d’abord", line: "Montrez le code avant de l’expliquer." },
      askFirst: { label: "+ Demander d’abord", line: "Demandez avant les gros remaniements." }
    },
    memory: {
      label: "Retenir des éléments des chats",
      detail:
        "Mokun garde de courtes notes qu’il peut réutiliser. Vous pouvez voir et supprimer chacune dans {{where}}."
    },
    privacy:
      "Enregistré sur {{device}}. Avec un modèle dans le cloud, il est envoyé avec vos messages.",
    unsupported: "Cette version du runtime Mokun ne gère pas encore la personnalisation.",
    loadFailed: "Vos réglages n’ont pas pu être chargés.",
    saveFailed: "Votre modification n’a pas pu être enregistrée."
  },
  "zh-Hans": {
    styleCard: "回答风格",
    length: {
      label: "篇幅",
      brief: "简短",
      balanced: "适中",
      thorough: "详尽"
    },
    tone: {
      label: "语气",
      playful: "俏皮",
      warm: "亲切",
      neutral: "中性"
    },
    structure: {
      label: "标题和列表",
      detail: "为较长的回答分段组织"
    },
    emoji: {
      label: "表情符号",
      detail: "允许回答中使用表情符号"
    },
    language: {
      label: "语言",
      auto: "跟随我的语言"
    },
    preview: {
      label: "预览",
      languageAuto: "回复使用你输入的语言。",
      languageNamed: "回复使用{{language}}。",
      question: "今晚用鸡蛋、意面和一点奶酪，可以做什么？",
      emoji: { playful: "🍝", warm: "✨" },
      opener: {
        playful: "好消息：晚饭已经有了，只是你还不知道。",
        warm: "这个搭配很不错，给你一个简单的做法。"
      },
      closer: { playful: "祝你胃口大开。" },
      brief:
        "做一份快手卡邦尼意面：煮好意面，把鸡蛋和奶酪碎打匀，离火后拌入热意面，再撒上足量黑胡椒。",
      balanced:
        "做一份简单的卡邦尼意面。\n\n煮好意面，留一杯煮面水。把两个鸡蛋和一把奶酪碎打匀。\n\n把锅离火，将热意面和蛋液、少许煮面水拌匀，直到变得顺滑浓稠，最后撒上黑胡椒。",
      thorough:
        "一份快手卡邦尼意面，大约 15 分钟就能做好。\n\n### 食材\n- 200 克意面\n- 2 个鸡蛋和一把奶酪碎\n- 黑胡椒，以及煮面水用的盐\n\n### 步骤\n- 用盐水煮意面，留一杯煮面水。\n- 把鸡蛋和奶酪打匀。\n- 离火后，将热意面和蛋液、少许煮面水拌匀，直到顺滑浓稠。\n\n### 小贴士\n- 锅一定要离火，否则鸡蛋会结块。\n- 有培根或蘑菇？先煎一下再拌进去。",
      thoroughPlain:
        "一份快手卡邦尼意面，大约 15 分钟就能做好。需要 200 克意面、两个鸡蛋、一把奶酪碎、黑胡椒，以及煮面水用的盐。\n\n用盐水煮意面，留一杯煮面水。把鸡蛋和奶酪打匀，然后把锅离火，将热意面和蛋液、少许煮面水拌匀，直到变得顺滑浓稠。\n\n锅一定要离火，否则鸡蛋会结块。如果有培根或蘑菇，先煎一下再拌进去。"
    },
    aboutCard: "关于你",
    preferredName: {
      label: "希望 Mokun 怎么称呼你？",
      placeholder: "例如：小明"
    },
    aboutUser: {
      label: "Mokun 应该了解你的什么？",
      placeholder: "例如：我是海德堡的产品设计师，主要用 React 做网页原型，用德语和英语写作。"
    },
    instructions: {
      label: "Mokun 应该怎样回答？",
      placeholder: "例如：不要铺垫，直接说重点。先给代码再解释。大幅重构前先问我。"
    },
    counter: "{{used}} / {{limit}}",
    chips: {
      insert: "添加“{{text}}”",
      role: { label: "+ 我的职位", line: "我的职位是" },
      tools: { label: "+ 我用的工具", line: "我最常用的工具：" },
      languages: { label: "+ 语言", line: "我使用的语言：" },
      skipPreamble: { label: "+ 不要铺垫", line: "不要铺垫，直接说重点。" },
      codeFirst: { label: "+ 先给代码", line: "先给代码再解释。" },
      askFirst: { label: "+ 先问我", line: "大幅重构前先问我。" }
    },
    memory: {
      label: "记住聊天中的内容",
      detail: "Mokun 会保存可以重复使用的简短笔记。你可以在 {{where}} 中查看并删除每一条。"
    },
    privacy: "保存在{{device}}上。使用云端模型时，会随你的消息一起发送。",
    unsupported: "这个版本的 Mokun 运行时还不支持个性化。",
    loadFailed: "无法加载你的设置。",
    saveFailed: "无法保存你的更改。"
  },
  ja: {
    styleCard: "回答スタイル",
    length: {
      label: "長さ",
      brief: "簡潔",
      balanced: "標準",
      thorough: "詳細"
    },
    tone: {
      label: "トーン",
      playful: "遊び心",
      warm: "やさしい",
      neutral: "ニュートラル"
    },
    structure: {
      label: "見出しと箇条書き",
      detail: "長めの回答を構造化する"
    },
    emoji: {
      label: "絵文字",
      detail: "回答に絵文字を使ってよい"
    },
    language: {
      label: "言語",
      auto: "自分の言語に合わせる"
    },
    preview: {
      label: "プレビュー",
      languageAuto: "返信は書いた言語で届きます。",
      languageNamed: "返信は{{language}}で届きます。",
      question: "今夜、卵とパスタと少しのチーズで何が作れますか？",
      emoji: { playful: "🍝", warm: "✨" },
      opener: {
        playful: "朗報です。夕食はもうそろっています。気づいていないだけです。",
        warm: "すてきな組み合わせですね。簡単なアイデアをご紹介します。"
      },
      closer: { playful: "どうぞ召し上がれ。" },
      brief:
        "手早くカルボナーラを作ります。パスタをゆで、卵と粉チーズを混ぜ、火から下ろして熱いパスタに和え、黒こしょうをたっぷりかけます。",
      balanced:
        "シンプルなカルボナーラを作ります。\n\nパスタをゆでて、ゆで汁をカップ 1 杯分とっておきます。卵 2 個と粉チーズひとつかみを混ぜます。\n\nフライパンを火から下ろし、熱いパスタに卵液とゆで汁を少し加えて、とろりとするまで和え、最後に黒こしょうをかけます。",
      thorough:
        "手早く作れるカルボナーラです。約 15 分でできます。\n\n### 材料\n- パスタ 200 g\n- 卵 2 個と粉チーズひとつかみ\n- 黒こしょう、ゆでる湯用の塩\n\n### 手順\n- 塩を入れた湯でパスタをゆで、ゆで汁をカップ 1 杯分とっておく。\n- 卵と粉チーズを混ぜる。\n- 火から下ろし、熱いパスタに卵液とゆで汁を少し加えて、とろりとするまで和える。\n\n### コツ\n- 必ず火から下ろして和えます。火にかけたままだと卵が固まってしまいます。\n- ベーコンやきのこがあれば、先に炒めて加えます。",
      thoroughPlain:
        "手早く作れるカルボナーラです。約 15 分でできます。材料はパスタ 200 g、卵 2 個、粉チーズひとつかみ、黒こしょう、ゆでる湯用の塩です。\n\n塩を入れた湯でパスタをゆで、ゆで汁をカップ 1 杯分とっておきます。卵と粉チーズを混ぜ、フライパンを火から下ろして、熱いパスタに卵液とゆで汁を少し加え、とろりとするまで和えます。\n\n必ず火から下ろして和えます。火にかけたままだと卵が固まってしまいます。ベーコンやきのこがあれば、先に炒めて加えます。"
    },
    aboutCard: "自分について",
    preferredName: {
      label: "Mokun からの呼び名",
      placeholder: "例：アレックス"
    },
    aboutUser: {
      label: "Mokun に知っておいてほしいこと",
      placeholder:
        "例：ハイデルベルクで働くプロダクトデザイナーです。主に React で Web のプロトタイプを作り、ドイツ語と英語で書きます。"
    },
    instructions: {
      label: "Mokun の回答のしかた",
      placeholder:
        "例：前置きは省いてください。説明の前にコードを見せてください。大きなリファクタリングの前に確認してください。"
    },
    counter: "{{used}} / {{limit}}",
    chips: {
      insert: "「{{text}}」を追加",
      role: { label: "+ 役割", line: "仕事は" },
      tools: { label: "+ 使うツール", line: "よく使うツール：" },
      languages: { label: "+ 言語", line: "書く言語：" },
      skipPreamble: { label: "+ 前置きなし", line: "前置きは省いてください。" },
      codeFirst: { label: "+ コード優先", line: "説明の前にコードを見せてください。" },
      askFirst: { label: "+ 先に確認", line: "大きなリファクタリングの前に確認してください。" }
    },
    memory: {
      label: "チャットの内容を覚える",
      detail: "Mokun は再利用できる短いメモを保存します。{{where}}ですべて確認・削除できます。"
    },
    privacy:
      "{{device}}に保存されます。クラウドのモデルを使う場合は、メッセージと一緒に送信されます。",
    unsupported: "このバージョンの Mokun ランタイムは、まだパーソナライズに対応していません。",
    loadFailed: "設定を読み込めませんでした。",
    saveFailed: "変更を保存できませんでした。"
  }
};
