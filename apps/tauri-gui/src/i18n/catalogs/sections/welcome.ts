import type { SectionCatalogs } from "../section.js";

/** Greetings are pools (`welcome-greetings.ts` reads each with `returnObjects`); keys only order them. */
const en = {
  spaces: {
    code: {
      label: "Code",
      subtitle: "Open a project and build it together."
    },
    chat: {
      label: "Chat",
      subtitle: "Ask anything, no project needed."
    },
    design: {
      label: "Design",
      subtitle: "Sites, decks and prototypes with a live preview."
    }
  },
  recent: "Recent",
  recentSubtitle: "Your last spaces, without the archaeology.",
  emptyTitle: "Nothing here yet.",
  emptyText: "Open one good project and this area will become your cozy little launch shelf.",
  card: {
    label: "{{label}}: {{subtitle}}",
    labelLastUsed: "{{label}}: {{subtitle}}, last used",
    opening: "Opening…",
    lastUsed: "Last used"
  },
  recentRow: {
    open: "Open {{name}}",
    openKind: "Open {{name}}, {{kind}}",
    actions: "{{name}} actions",
    remove: "Remove from recents"
  },
  codeStart: {
    title: "What are we building?",
    chooseFolder: "Choose folder…",
    folderChip: "Folder: {{name}}",
    needsFolder: "Mokun works in a project folder — choose one to start.",
    placeholder: "Describe what to build, fix or explain",
    recentFolders: "Recent folders"
  },
  greetingNamed: {
    morning: "Good morning, {{name}}.",
    afternoon: "Good afternoon, {{name}}.",
    evening: "Good evening, {{name}}.",
    night: "Working late, {{name}}?"
  },
  greetings: {
    earlyMorning: {
      g1: "The early bird gets the best code.",
      g2: "Coffee first, then magic.",
      g3: "Dawn patrol — let's build something quiet and good.",
      g4: "Before the inbox fills up, we create.",
      g5: "Fresh morning, fresh ideas.",
      g6: "You're up early. Let's make it count.",
      g7: "The world is still sleeping. Perfect focus time.",
      g8: "Morning clarity is a superpower.",
      g9: "Rise, stretch, ship.",
      g10: "Nothing like a sunrise commit.",
      g11: "A calm start to a fresh day.",
      g12: "First light, first idea.",
      g13: "Take a breath. The day is yours."
    },
    morning: {
      g1: "Good morning! What shall we build today?",
      g2: "The day is young and full of possibility.",
      g3: "Morning momentum — let's ride it.",
      g4: "Clear skies, clear mind, clear code.",
      g5: "New day, new features to dream up.",
      g6: "Let's make today productive and fun.",
      g7: "Top of the morning to you and your codebase.",
      g8: "Morning! Time to turn ideas into reality.",
      g9: "The sun is up, and so are we.",
      g10: "A fresh start awaits.",
      g11: "Plenty of day ahead. Where shall we begin?",
      g12: "Fresh coffee, fresh page.",
      g13: "Let's turn today's to-do list into done."
    },
    midday: {
      g1: "Midday momentum check — still going strong?",
      g2: "Lunchtime energy. Let's keep shipping.",
      g3: "Noon already? Time moves fast when you're building.",
      g4: "Half the day done, infinite potential left.",
      g5: "Peak daylight, peak productivity.",
      g6: "Midday is for the big swings.",
      g7: "Let's power through the afternoon together.",
      g8: "Post-lunch? Let's channel that energy.",
      g9: "The sun is high and so is morale.",
      g10: "Perfect time for a deep-focus session.",
      g11: "Halfway through the day — how's it going?",
      g12: "A good moment to tackle the tricky part.",
      g13: "Take a breather, then pick it back up."
    },
    afternoon: {
      g1: "Afternoon vibes. Let's finish something great.",
      g2: "The afternoon stretch — your second wind awaits.",
      g3: "Golden hour for golden code.",
      g4: "Still daylight, still time to ship.",
      g5: "Afternoon check-in — how can I help?",
      g6: "Let's make the most of these hours.",
      g7: "The afternoon is secretly the most creative time.",
      g8: "Winding down? Or winding up for a sprint?",
      g9: "Tea time and type time.",
      g10: "Late afternoon magic incoming.",
      g11: "The afternoon is a good time to finish what you started.",
      g12: "One thing at a time. What's next?",
      g13: "Still plenty of time to get something done."
    },
    evening: {
      g1: "Good evening! Winding down or warming up?",
      g2: "Evening session unlocked.",
      g3: "The quiet hours are the best for creating.",
      g4: "Sunset coding — there's something poetic about it.",
      g5: "Evening mode: cozy and productive.",
      g6: "The day is settling, but ideas never sleep.",
      g7: "Let's squeeze one more great thing out of today.",
      g8: "Evening. When side projects come alive.",
      g9: "Candles lit, editor open, let's go.",
      g10: "The best features are written after dinner.",
      g11: "A quiet evening is a good time for good ideas.",
      g12: "The day's work is done. Anything left to explore?",
      g13: "Settle in — we have all evening."
    },
    lateNight: {
      g1: "Night owl mode activated.",
      g2: "Late night? The code doesn't judge.",
      g3: "Burning the midnight oil with style.",
      g4: "When the world sleeps, builders dream awake.",
      g5: "Night shift energy — quiet and powerful.",
      g6: "The stars are out. So is your creativity.",
      g7: "Late nights build great things.",
      g8: "Ssh. It's just us and the compiler now.",
      g9: "Nocturnal coding is an art form.",
      g10: "The moon approves of your dedication.",
      g11: "Quiet hours, clear head.",
      g12: "Still up? Let's make it a good one.",
      g13: "The house is quiet. Let's use it well."
    },
    deepNight: {
      g1: "It's very late. You sure? Let's go then.",
      g2: "The deepest hours make the boldest code.",
      g3: "Deep in the night? Legends are built at this hour.",
      g4: "Everyone else is dreaming. You're doing.",
      g5: "The night is darkest before the deploy.",
      g6: "No distractions, no meetings, just flow.",
      g7: "Up this late? Must be important. Let's nail it.",
      g8: "Late-late night. I'm here for it.",
      g9: "The small hours are all yours.",
      g10: "Can't sleep? Let's put the time to use.",
      g11: "Quiet, dark and focused."
    },
    monday: {
      g1: "Monday! Fresh slate, fresh energy.",
      g2: "New week, new wins to chase.",
      g3: "Monday doesn't stand a chance against us.",
      g4: "The week starts now. Let's set the tone.",
      g5: "Monday motivation: you showed up. That's half the battle.",
      g6: "First day of the week — first commit of many.",
      g7: "Mondays are for bold beginnings.",
      g8: "Let's make this Monday feel like a Friday.",
      g9: "A new week, a clean page.",
      g10: "Start small, finish strong."
    },
    friday: {
      g1: "Friday! Ship it and enjoy the weekend.",
      g2: "TGIF — one last push before rest.",
      g3: "Friday mode: ship fast, break nothing.",
      g4: "Almost weekend. Let's end on a high note.",
      g5: "Friday deploys? Brave. I respect it.",
      g6: "End the week with a flourish.",
      g7: "Friday feeling: optimistic and caffeinated.",
      g8: "Wrap it up beautifully — you've earned the weekend.",
      g9: "The week is almost done — what's left?",
      g10: "Finish what matters, then enjoy your weekend."
    },
    saturday: {
      g1: "Saturday coding? You must really love this.",
      g2: "Weekend project time — the fun kind.",
      g3: "Saturday vibes: no deadlines, just passion.",
      g4: "The weekend belongs to side projects.",
      g5: "Casual Saturday creation session.",
      g6: "No standups, no sprints — just building.",
      g7: "Saturday: the day you build what you actually want.",
      g8: "Weekend warrior mode engaged.",
      g9: "No rush today. What are you curious about?",
      g10: "Saturday is for the things you've been putting off."
    },
    sunday: {
      g1: "Sunday evening prep, or Sunday morning play?",
      g2: "Lazy Sunday with a sprinkle of productivity.",
      g3: "Sunday: perfect for exploring new ideas.",
      g4: "Rest day coding hits different.",
      g5: "A gentle Sunday session awaits.",
      g6: "Sunday — the day for thoughtful creation.",
      g7: "Recharge and reflect. Or code wildly. Your call.",
      g8: "Sunday serenity meets creative spark.",
      g9: "A slow Sunday is a good time for big ideas.",
      g10: "Take it easy. We can start with something small."
    }
  }
} as const;

export const welcome: SectionCatalogs<typeof en> = {
  en,
  de: {
    spaces: {
      code: {
        label: "Code",
        subtitle: "Öffne ein Projekt, dann bauen wir gemeinsam los."
      },
      chat: {
        label: "Chat",
        subtitle: "Frag alles – ganz ohne Projekt."
      },
      design: {
        label: "Design",
        subtitle: "Websites, Präsentationen und Prototypen mit Live-Vorschau."
      }
    },
    recent: "Zuletzt verwendet",
    recentSubtitle: "Deine letzten Bereiche, ohne langes Suchen.",
    emptyTitle: "Noch nichts hier.",
    emptyText:
      "Öffne ein gutes Projekt, und dieser Bereich wird zu deinem gemütlichen kleinen Startregal.",
    card: {
      label: "{{label}}: {{subtitle}}",
      labelLastUsed: "{{label}}: {{subtitle}}, zuletzt verwendet",
      opening: "Wird geöffnet…",
      lastUsed: "Zuletzt verwendet"
    },
    recentRow: {
      open: "{{name}} öffnen",
      openKind: "{{name}} öffnen, {{kind}}",
      actions: "Aktionen für {{name}}",
      remove: "Aus „Zuletzt verwendet“ entfernen"
    },
    codeStart: {
      title: "Woran arbeiten wir?",
      chooseFolder: "Ordner auswählen…",
      folderChip: "Ordner: {{name}}",
      needsFolder: "Mokun arbeitet in einem Projektordner – wähle einen, um zu starten.",
      placeholder: "Beschreibe, was gebaut, repariert oder erklärt werden soll",
      recentFolders: "Zuletzt verwendete Ordner"
    },
    greetingNamed: {
      morning: "Guten Morgen, {{name}}.",
      afternoon: "Guten Tag, {{name}}.",
      evening: "Guten Abend, {{name}}.",
      night: "Noch wach, {{name}}?"
    },
    greetings: {
      earlyMorning: {
        g1: "Der frühe Vogel schreibt den besten Code.",
        g2: "Erst Kaffee, dann Magie.",
        g3: "Morgendämmerung – lass uns etwas Ruhiges und Gutes bauen.",
        g4: "Bevor sich das Postfach füllt, erschaffen wir.",
        g5: "Frischer Morgen, frische Ideen.",
        g6: "Du bist früh dran. Lass es uns nutzen.",
        g7: "Die Welt schläft noch. Perfekte Zeit zum Fokussieren.",
        g8: "Morgendliche Klarheit ist eine Superkraft.",
        g9: "Aufstehen, strecken, ausliefern.",
        g10: "Nichts geht über einen Commit bei Sonnenaufgang.",
        g11: "Ein ruhiger Start in einen frischen Tag.",
        g12: "Erstes Licht, erste Idee.",
        g13: "Atme durch. Der Tag gehört dir."
      },
      morning: {
        g1: "Guten Morgen! Was bauen wir heute?",
        g2: "Der Tag ist jung und voller Möglichkeiten.",
        g3: "Morgendlicher Schwung – lass ihn uns nutzen.",
        g4: "Klarer Himmel, klarer Kopf, klarer Code.",
        g5: "Neuer Tag, neue Features zum Erträumen.",
        g6: "Machen wir den Tag produktiv und unterhaltsam.",
        g7: "Einen wunderschönen guten Morgen dir und deiner Codebasis.",
        g8: "Morgen! Zeit, Ideen Wirklichkeit werden zu lassen.",
        g9: "Die Sonne ist auf – und wir auch.",
        g10: "Ein frischer Start wartet.",
        g11: "Der Tag hat noch viel zu bieten. Wo fangen wir an?",
        g12: "Frischer Kaffee, frische Seite.",
        g13: "Machen wir aus der heutigen To-do-Liste eine Erledigt-Liste."
      },
      midday: {
        g1: "Mittagscheck – noch voll in Fahrt?",
        g2: "Mittagsenergie. Weiter ausliefern.",
        g3: "Schon Mittag? Die Zeit vergeht schnell, wenn man baut.",
        g4: "Der halbe Tag ist geschafft, unendlich viel Potenzial bleibt.",
        g5: "Volles Tageslicht, volle Produktivität.",
        g6: "Der Mittag ist für die großen Würfe.",
        g7: "Lass uns gemeinsam durch den Nachmittag powern.",
        g8: "Nach dem Mittagessen? Nutzen wir die Energie.",
        g9: "Die Sonne steht hoch, die Stimmung auch.",
        g10: "Perfekte Zeit für eine konzentrierte Session.",
        g11: "Halbzeit – wie läuft's?",
        g12: "Ein guter Moment für den kniffligen Teil.",
        g13: "Kurz durchatmen, dann geht's weiter."
      },
      afternoon: {
        g1: "Nachmittagsstimmung. Bringen wir etwas Großartiges zu Ende.",
        g2: "Der Nachmittag – deine zweite Luft wartet.",
        g3: "Goldene Stunde für goldenen Code.",
        g4: "Noch hell, noch Zeit zum Ausliefern.",
        g5: "Kurzer Nachmittagscheck – wie kann ich helfen?",
        g6: "Holen wir das Beste aus diesen Stunden heraus.",
        g7: "Der Nachmittag ist heimlich die kreativste Zeit.",
        g8: "Feierabend in Sicht? Oder Anlauf für einen Sprint?",
        g9: "Teezeit ist Tippzeit.",
        g10: "Spätnachmittags-Magie im Anflug.",
        g11: "Der Nachmittag eignet sich gut, um zu Ende zu bringen, was du begonnen hast.",
        g12: "Eins nach dem anderen. Was kommt als Nächstes?",
        g13: "Es bleibt noch genug Zeit, um etwas zu schaffen."
      },
      evening: {
        g1: "Guten Abend! Feierabend oder erst richtig loslegen?",
        g2: "Abendsitzung freigeschaltet.",
        g3: "Die ruhigen Stunden sind die besten zum Erschaffen.",
        g4: "Coden bei Sonnenuntergang – das hat etwas Poetisches.",
        g5: "Abendmodus: gemütlich und produktiv.",
        g6: "Der Tag kommt zur Ruhe, aber Ideen schlafen nie.",
        g7: "Holen wir noch eine großartige Sache aus dem Tag heraus.",
        g8: "Abend. Zeit, in der Nebenprojekte aufblühen.",
        g9: "Kerzen an, Editor offen, los geht’s.",
        g10: "Die besten Features entstehen nach dem Abendessen.",
        g11: "Ein ruhiger Abend ist eine gute Zeit für gute Ideen.",
        g12: "Der Tag ist geschafft. Gibt es noch etwas zu entdecken?",
        g13: "Mach es dir bequem – wir haben den ganzen Abend."
      },
      lateNight: {
        g1: "Nachteulen-Modus aktiviert.",
        g2: "Spät geworden? Der Code urteilt nicht.",
        g3: "Nachtschicht mit Stil.",
        g4: "Wenn die Welt schläft, träumen die Macher mit offenen Augen.",
        g5: "Nachtschicht-Energie – leise und kraftvoll.",
        g6: "Die Sterne sind draußen. Deine Kreativität auch.",
        g7: "Lange Nächte bauen großartige Dinge.",
        g8: "Psst. Jetzt sind nur noch wir und der Compiler wach.",
        g9: "Nächtliches Coden ist eine Kunstform.",
        g10: "Der Mond ist beeindruckt von deinem Einsatz.",
        g11: "Stille Stunden, klarer Kopf.",
        g12: "Noch wach? Dann machen wir was Gutes daraus.",
        g13: "Im Haus ist es still. Nutzen wir das."
      },
      deepNight: {
        g1: "Es ist sehr spät. Sicher? Na dann los.",
        g2: "Die tiefsten Stunden bringen den kühnsten Code.",
        g3: "Mitten in der Nacht? Zu dieser Stunde entstehen Legenden.",
        g4: "Alle anderen träumen. Du machst.",
        g5: "Die Nacht ist am dunkelsten vor dem Deploy.",
        g6: "Keine Ablenkung, keine Meetings, nur Flow.",
        g7: "So spät noch wach? Muss wichtig sein. Ziehen wir’s durch.",
        g8: "Spät, sehr spät. Ich bin dabei.",
        g9: "Die Stunden nach Mitternacht gehören dir.",
        g10: "Kannst du nicht schlafen? Dann nutzen wir die Zeit.",
        g11: "Ruhig, dunkel und konzentriert."
      },
      monday: {
        g1: "Montag! Neues Spiel, neue Energie.",
        g2: "Neue Woche, neue Erfolge.",
        g3: "Der Montag hat gegen uns keine Chance.",
        g4: "Die Woche beginnt jetzt. Geben wir den Ton an.",
        g5: "Montagsmotivation: Du bist da. Das ist schon die halbe Miete.",
        g6: "Erster Tag der Woche – der erste von vielen Commits.",
        g7: "Montage sind für mutige Anfänge.",
        g8: "Machen wir aus diesem Montag einen gefühlten Freitag.",
        g9: "Eine neue Woche, eine leere Seite.",
        g10: "Klein anfangen, stark abschließen."
      },
      friday: {
        g1: "Freitag! Ausliefern und das Wochenende genießen.",
        g2: "Endlich Freitag – ein letzter Schub vor der Pause.",
        g3: "Freitagsmodus: schnell ausliefern, nichts kaputt machen.",
        g4: "Fast Wochenende. Lass uns mit einem Highlight abschließen.",
        g5: "Freitags deployen? Mutig. Respekt.",
        g6: "Beende die Woche mit Schwung.",
        g7: "Freitagsgefühl: optimistisch und koffeiniert.",
        g8: "Schließ es schön ab – du hast dir das Wochenende verdient.",
        g9: "Die Woche ist fast geschafft – was steht noch an?",
        g10: "Erledige, was wichtig ist, und genieß dann dein Wochenende."
      },
      saturday: {
        g1: "Samstags coden? Du liebst das wirklich.",
        g2: "Zeit fürs Wochenendprojekt – die schöne Sorte.",
        g3: "Samstagsstimmung: keine Deadlines, nur Leidenschaft.",
        g4: "Das Wochenende gehört den Nebenprojekten.",
        g5: "Entspannte Samstags-Session.",
        g6: "Keine Standups, keine Sprints – einfach bauen.",
        g7: "Samstag: der Tag, an dem du baust, was du wirklich willst.",
        g8: "Wochenendkrieger-Modus aktiviert.",
        g9: "Heute keine Eile. Worauf bist du neugierig?",
        g10: "Samstag ist für das, was du schon lange vor dir herschiebst."
      },
      sunday: {
        g1: "Vorbereitung am Sonntagabend oder Spielerei am Sonntagmorgen?",
        g2: "Fauler Sonntag mit einer Prise Produktivität.",
        g3: "Sonntag: perfekt, um neue Ideen zu erkunden.",
        g4: "Coden am Ruhetag fühlt sich anders an.",
        g5: "Eine gemütliche Sonntags-Session wartet.",
        g6: "Sonntag – der Tag für durchdachtes Erschaffen.",
        g7: "Auftanken und nachdenken. Oder wild coden. Du entscheidest.",
        g8: "Sonntagsruhe trifft auf kreativen Funken.",
        g9: "Ein gemütlicher Sonntag ist genau richtig für große Ideen.",
        g10: "Lass es ruhig angehen. Wir können mit etwas Kleinem anfangen."
      }
    }
  },
  es: {
    spaces: {
      code: {
        label: "Código",
        subtitle: "Abre un proyecto y constrúyelo en equipo."
      },
      chat: {
        label: "Chat",
        subtitle: "Pregunta lo que quieras, sin necesidad de proyecto."
      },
      design: {
        label: "Diseño",
        subtitle: "Sitios, presentaciones y prototipos con vista previa en vivo."
      }
    },
    recent: "Recientes",
    recentSubtitle: "Tus últimos espacios, sin tener que excavar.",
    emptyTitle: "Aún no hay nada.",
    emptyText:
      "Abre un buen proyecto y esta zona se convertirá en tu acogedora estantería de inicio.",
    card: {
      label: "{{label}}: {{subtitle}}",
      labelLastUsed: "{{label}}: {{subtitle}}, usado por última vez",
      opening: "Abriendo…",
      lastUsed: "Usado por última vez"
    },
    recentRow: {
      open: "Abrir {{name}}",
      openKind: "Abrir {{name}}, {{kind}}",
      actions: "Acciones de {{name}}",
      remove: "Quitar de Recientes"
    },
    codeStart: {
      title: "¿Qué construimos?",
      chooseFolder: "Elegir carpeta…",
      folderChip: "Carpeta: {{name}}",
      needsFolder: "Mokun trabaja en una carpeta de proyecto: elige una para empezar.",
      placeholder: "Describe qué construir, arreglar o explicar",
      recentFolders: "Carpetas recientes"
    },
    greetingNamed: {
      morning: "Buenos días, {{name}}.",
      afternoon: "Buenas tardes, {{name}}.",
      evening: "Buenas noches, {{name}}.",
      night: "¿Sigues despierto, {{name}}?"
    },
    greetings: {
      earlyMorning: {
        g1: "Al que madruga, el mejor código.",
        g2: "Primero café, luego magia.",
        g3: "Turno del alba: construyamos algo tranquilo y bueno.",
        g4: "Antes de que se llene la bandeja de entrada, creamos.",
        g5: "Mañana fresca, ideas frescas.",
        g6: "Has madrugado. Que valga la pena.",
        g7: "El mundo aún duerme. Momento perfecto para concentrarse.",
        g8: "La claridad de la mañana es un superpoder.",
        g9: "Levántate, estírate, publica.",
        g10: "No hay nada como un commit al amanecer.",
        g11: "Un comienzo tranquilo para un día nuevo.",
        g12: "Primera luz, primera idea.",
        g13: "Respira hondo. El día es tuyo."
      },
      morning: {
        g1: "¡Buenos días! ¿Qué construimos hoy?",
        g2: "El día es joven y está lleno de posibilidades.",
        g3: "Impulso matutino: aprovechémoslo.",
        g4: "Cielo despejado, mente despejada, código limpio.",
        g5: "Nuevo día, nuevas funciones por imaginar.",
        g6: "Hagamos que hoy sea productivo y divertido.",
        g7: "Muy buenos días a ti y a tu código.",
        g8: "¡Buenos días! Hora de convertir ideas en realidad.",
        g9: "El sol ya salió, y nosotros también.",
        g10: "Te espera un nuevo comienzo.",
        g11: "Aún queda mucho día. ¿Por dónde empezamos?",
        g12: "Café recién hecho, página en blanco.",
        g13: "Convirtamos la lista de tareas de hoy en tareas hechas."
      },
      midday: {
        g1: "Control de mediodía: ¿sigues con energía?",
        g2: "Energía de la hora de comer. Sigamos publicando.",
        g3: "¿Ya es mediodía? El tiempo vuela cuando construyes.",
        g4: "Medio día hecho, potencial infinito por delante.",
        g5: "Pleno día, plena productividad.",
        g6: "El mediodía es para las grandes apuestas.",
        g7: "Superemos la tarde juntos.",
        g8: "¿Después de comer? Canalicemos esa energía.",
        g9: "El sol está alto, y la moral también.",
        g10: "Momento perfecto para una sesión de concentración profunda.",
        g11: "A mitad del día. ¿Cómo va todo?",
        g12: "Buen momento para abordar la parte difícil.",
        g13: "Tómate un respiro y retoma después."
      },
      afternoon: {
        g1: "Ambiente de tarde. Terminemos algo genial.",
        g2: "El tramo de la tarde: te espera un segundo aire.",
        g3: "Hora dorada para código de oro.",
        g4: "Aún hay luz, aún hay tiempo para publicar.",
        g5: "Repaso de la tarde: ¿en qué te ayudo?",
        g6: "Aprovechemos al máximo estas horas.",
        g7: "La tarde es, en secreto, el momento más creativo.",
        g8: "¿Bajando el ritmo? ¿O tomando impulso para un sprint?",
        g9: "Hora del té, hora de teclear.",
        g10: "Se acerca la magia de última hora de la tarde.",
        g11: "La tarde es buen momento para terminar lo que empezaste.",
        g12: "Una cosa a la vez. ¿Qué sigue?",
        g13: "Aún hay tiempo de sobra para sacar algo adelante."
      },
      evening: {
        g1: "¡Buenas noches! ¿Bajando el ritmo o calentando motores?",
        g2: "Sesión de noche desbloqueada.",
        g3: "Las horas tranquilas son las mejores para crear.",
        g4: "Programar al atardecer tiene algo de poético.",
        g5: "Modo noche: acogedor y productivo.",
        g6: "El día se calma, pero las ideas nunca duermen.",
        g7: "Saquémosle una cosa genial más al día.",
        g8: "Noche. Cuando los proyectos personales cobran vida.",
        g9: "Velas encendidas, editor abierto, vamos allá.",
        g10: "Las mejores funciones se escriben después de cenar.",
        g11: "Una noche tranquila es buen momento para las buenas ideas.",
        g12: "El trabajo del día está hecho. ¿Algo más que explorar?",
        g13: "Acomódate, tenemos toda la velada."
      },
      lateNight: {
        g1: "Modo búho nocturno activado.",
        g2: "¿Trasnochando? El código no juzga.",
        g3: "Quemando las pestañas con estilo.",
        g4: "Cuando el mundo duerme, los creadores sueñan despiertos.",
        g5: "Energía del turno de noche: silenciosa y potente.",
        g6: "Han salido las estrellas. Y tu creatividad también.",
        g7: "Las noches largas construyen grandes cosas.",
        g8: "Shhh. Ahora solo quedamos nosotros y el compilador.",
        g9: "Programar de noche es todo un arte.",
        g10: "La luna aprueba tu dedicación.",
        g11: "Horas tranquilas, mente despejada.",
        g12: "¿Todavía por aquí? Hagamos que valga la pena.",
        g13: "La casa está en silencio. Aprovechémoslo."
      },
      deepNight: {
        g1: "Es muy tarde. ¿Seguro? Pues vamos.",
        g2: "Las horas más profundas dan el código más audaz.",
        g3: "¿En plena noche? A esta hora nacen las leyendas.",
        g4: "Todos los demás sueñan. Tú haces.",
        g5: "La noche es más oscura justo antes del deploy.",
        g6: "Sin distracciones, sin reuniones, solo flow.",
        g7: "¿Aún en pie a estas horas? Será importante. Vamos con todo.",
        g8: "Muy, muy de noche. Me apunto.",
        g9: "Las altas horas de la noche son tuyas.",
        g10: "¿No puedes dormir? Aprovechemos el tiempo.",
        g11: "Silencio, oscuridad y concentración."
      },
      monday: {
        g1: "¡Lunes! Borrón y cuenta nueva, energía nueva.",
        g2: "Nueva semana, nuevos logros por conseguir.",
        g3: "El lunes no tiene nada que hacer contra nosotros.",
        g4: "La semana empieza ahora. Marquemos el ritmo.",
        g5: "Motivación de lunes: has venido. Eso ya es media batalla.",
        g6: "Primer día de la semana: el primer commit de muchos.",
        g7: "Los lunes son para comienzos audaces.",
        g8: "Hagamos que este lunes parezca un viernes.",
        g9: "Una semana nueva, una página en blanco.",
        g10: "Empieza poco a poco, termina con fuerza."
      },
      friday: {
        g1: "¡Viernes! Publícalo y disfruta del fin de semana.",
        g2: "¡Por fin viernes! Un último empujón antes de descansar.",
        g3: "Modo viernes: publicar rápido, no romper nada.",
        g4: "Casi fin de semana. Terminemos por todo lo alto.",
        g5: "¿Desplegar un viernes? Valiente. Lo respeto.",
        g6: "Cierra la semana con estilo.",
        g7: "Sensación de viernes: optimista y con cafeína.",
        g8: "Remátalo con estilo: te has ganado el fin de semana.",
        g9: "La semana casi termina. ¿Qué queda pendiente?",
        g10: "Termina lo importante y disfruta del fin de semana."
      },
      saturday: {
        g1: "¿Programando en sábado? Esto te encanta de verdad.",
        g2: "Hora del proyecto de fin de semana, del divertido.",
        g3: "Ambiente de sábado: sin plazos, solo pasión.",
        g4: "El fin de semana es para los proyectos personales.",
        g5: "Sesión creativa de sábado, sin prisas.",
        g6: "Sin dailies, sin sprints: solo construir.",
        g7: "Sábado: el día en que construyes lo que de verdad quieres.",
        g8: "Modo guerrero de fin de semana activado.",
        g9: "Hoy sin prisas. ¿Qué te da curiosidad?",
        g10: "El sábado es para lo que has ido aplazando."
      },
      sunday: {
        g1: "¿Preparativos de domingo por la noche o juego de domingo por la mañana?",
        g2: "Domingo perezoso con una pizca de productividad.",
        g3: "Domingo: perfecto para explorar ideas nuevas.",
        g4: "Programar en día de descanso se siente distinto.",
        g5: "Te espera una sesión de domingo tranquila.",
        g6: "Domingo: el día para crear con calma.",
        g7: "Recarga y reflexiona. O programa a lo loco. Tú decides.",
        g8: "La calma del domingo se encuentra con la chispa creativa.",
        g9: "Un domingo tranquilo es ideal para las grandes ideas.",
        g10: "Con calma. Podemos empezar por algo pequeño."
      }
    }
  },
  fr: {
    spaces: {
      code: {
        label: "Code",
        subtitle: "Ouvrez un projet et construisons-le ensemble."
      },
      chat: {
        label: "Chat",
        subtitle: "Posez n’importe quelle question, sans projet."
      },
      design: {
        label: "Design",
        subtitle: "Sites, présentations et prototypes avec aperçu en direct."
      }
    },
    recent: "Récents",
    recentSubtitle: "Vos derniers espaces, sans fouilles archéologiques.",
    emptyTitle: "Rien pour l’instant.",
    emptyText: "Ouvrez un bon projet et cette zone deviendra votre petite étagère de lancement.",
    card: {
      label: "{{label}} : {{subtitle}}",
      labelLastUsed: "{{label}} : {{subtitle}}, utilisé en dernier",
      opening: "Ouverture…",
      lastUsed: "Utilisé en dernier"
    },
    recentRow: {
      open: "Ouvrir {{name}}",
      openKind: "Ouvrir {{name}}, {{kind}}",
      actions: "Actions pour {{name}}",
      remove: "Retirer des récents"
    },
    codeStart: {
      title: "Que construisons-nous ?",
      chooseFolder: "Choisir un dossier…",
      folderChip: "Dossier : {{name}}",
      needsFolder: "Mokun travaille dans un dossier de projet ; choisissez-en un pour commencer.",
      placeholder: "Décrivez ce qu’il faut créer, corriger ou expliquer",
      recentFolders: "Dossiers récents"
    },
    greetingNamed: {
      morning: "Bonjour {{name}}.",
      afternoon: "Bon après-midi, {{name}}.",
      evening: "Bonsoir {{name}}.",
      night: "Encore debout, {{name}} ?"
    },
    greetings: {
      earlyMorning: {
        g1: "L’avenir appartient à ceux qui codent tôt.",
        g2: "D’abord le café, ensuite la magie.",
        g3: "Patrouille de l’aube — construisons quelque chose de calme et de beau.",
        g4: "Avant que la boîte de réception ne déborde, on crée.",
        g5: "Matin frais, idées fraîches.",
        g6: "Debout de bonne heure ? Profitons-en.",
        g7: "Le monde dort encore. Le moment idéal pour se concentrer.",
        g8: "La clarté du matin est un super-pouvoir.",
        g9: "Debout, on s’étire, on livre.",
        g10: "Rien ne vaut un commit au lever du soleil.",
        g11: "Un début tranquille pour une journée toute neuve.",
        g12: "Premières lueurs, première idée.",
        g13: "Respirez un instant. La journée vous appartient."
      },
      morning: {
        g1: "Bonjour ! Qu’allons-nous construire aujourd’hui ?",
        g2: "La journée commence et tout est possible.",
        g3: "L’élan du matin — profitons-en.",
        g4: "Ciel dégagé, esprit clair, code limpide.",
        g5: "Nouveau jour, nouvelles fonctionnalités à imaginer.",
        g6: "Rendons cette journée productive et agréable.",
        g7: "Le bonjour à vous et à votre code.",
        g8: "Bonjour ! C’est l’heure de concrétiser vos idées.",
        g9: "Le soleil est levé, et nous aussi.",
        g10: "Un nouveau départ vous attend.",
        g11: "Il reste beaucoup de journée. Par où commençons-nous ?",
        g12: "Café frais, page blanche.",
        g13: "Transformons la liste de choses à faire du jour en choses faites."
      },
      midday: {
        g1: "Point de mi-journée — toujours en pleine forme ?",
        g2: "L’énergie de midi. Continuons à livrer.",
        g3: "Déjà midi ? Le temps file quand on construit.",
        g4: "La moitié de la journée est passée, le potentiel reste infini.",
        g5: "Plein jour, pleine productivité.",
        g6: "Midi, c’est l’heure des grands projets.",
        g7: "Attaquons l’après-midi ensemble.",
        g8: "Après le déjeuner ? Canalisons cette énergie.",
        g9: "Le soleil est haut, le moral aussi.",
        g10: "Le moment idéal pour une séance de concentration.",
        g11: "La journée est à moitié écoulée — comment ça se passe ?",
        g12: "Un bon moment pour s’attaquer à la partie délicate.",
        g13: "Faites une pause, puis reprenez."
      },
      afternoon: {
        g1: "Ambiance d’après-midi. Terminons quelque chose de génial.",
        g2: "Le creux de l’après-midi — votre second souffle vous attend.",
        g3: "L’heure dorée pour du code en or.",
        g4: "Il fait encore jour, il est encore temps de livrer.",
        g5: "Point de l’après-midi — comment puis-je vous aider ?",
        g6: "Profitons au maximum de ces heures.",
        g7: "L’après-midi est en secret le moment le plus créatif.",
        g8: "On ralentit ? Ou on prend son élan pour un sprint ?",
        g9: "L’heure du thé, l’heure de taper.",
        g10: "La magie de fin d’après-midi arrive.",
        g11: "L’après-midi est idéal pour terminer ce que vous avez commencé.",
        g12: "Une chose à la fois. Et ensuite ?",
        g13: "Il reste largement le temps d’avancer."
      },
      evening: {
        g1: "Bonsoir ! On ralentit ou on s’échauffe ?",
        g2: "Session du soir débloquée.",
        g3: "Les heures calmes sont les meilleures pour créer.",
        g4: "Coder au coucher du soleil — il y a quelque chose de poétique.",
        g5: "Mode soirée : douillet et productif.",
        g6: "La journée s’apaise, mais les idées ne dorment jamais.",
        g7: "Tirons encore une belle chose de cette journée.",
        g8: "Le soir. Quand les projets perso prennent vie.",
        g9: "Bougies allumées, éditeur ouvert, c’est parti.",
        g10: "Les meilleures fonctionnalités s’écrivent après le dîner.",
        g11: "Une soirée calme fait de la place aux bonnes idées.",
        g12: "La journée de travail est terminée. Encore quelque chose à explorer ?",
        g13: "Installez-vous, nous avons toute la soirée."
      },
      lateNight: {
        g1: "Mode oiseau de nuit activé.",
        g2: "Tard dans la nuit ? Le code ne juge pas.",
        g3: "Veiller tard, avec style.",
        g4: "Quand le monde dort, les bâtisseurs rêvent éveillés.",
        g5: "L’énergie du service de nuit — calme et puissante.",
        g6: "Les étoiles sont sorties. Votre créativité aussi.",
        g7: "Les longues nuits font les grandes choses.",
        g8: "Chut. Il n’y a plus que nous et le compilateur.",
        g9: "Coder la nuit est un art.",
        g10: "La lune salue votre dévouement.",
        g11: "Heures calmes, esprit clair.",
        g12: "Encore debout ? Profitons-en bien.",
        g13: "La maison est silencieuse. Profitons-en."
      },
      deepNight: {
        g1: "Il est très tard. Vraiment ? Alors allons-y.",
        g2: "Les heures les plus profondes donnent le code le plus audacieux.",
        g3: "En pleine nuit ? C’est à cette heure-ci que naissent les légendes.",
        g4: "Tout le monde rêve. Vous, vous agissez.",
        g5: "C’est toujours plus sombre juste avant le déploiement.",
        g6: "Pas de distractions, pas de réunions, juste le flow.",
        g7: "Encore debout à cette heure ? Ça doit être important. Allons-y à fond.",
        g8: "Très, très tard. Je suis de la partie.",
        g9: "Les petites heures sont à vous.",
        g10: "Pas sommeil ? Mettons ce temps à profit.",
        g11: "Calme, obscurité et concentration."
      },
      monday: {
        g1: "Lundi ! Page blanche, énergie neuve.",
        g2: "Nouvelle semaine, nouvelles victoires à décrocher.",
        g3: "Le lundi n’a aucune chance contre nous.",
        g4: "La semaine commence maintenant. Donnons le ton.",
        g5: "Motivation du lundi : vous êtes là. C’est déjà la moitié du chemin.",
        g6: "Premier jour de la semaine — premier commit d’une longue série.",
        g7: "Le lundi, c’est fait pour les départs audacieux.",
        g8: "Faisons de ce lundi un vendredi.",
        g9: "Une nouvelle semaine, une page blanche.",
        g10: "Commencez petit, terminez en force."
      },
      friday: {
        g1: "Vendredi ! Livrez et profitez du week-end.",
        g2: "Enfin vendredi — un dernier effort avant le repos.",
        g3: "Mode vendredi : livrer vite, sans rien casser.",
        g4: "Bientôt le week-end. Finissons en beauté.",
        g5: "Déployer un vendredi ? Courageux. Respect.",
        g6: "Terminez la semaine en beauté.",
        g7: "Ambiance vendredi : optimiste et caféiné.",
        g8: "Bouclez tout en beauté — vous avez mérité le week-end.",
        g9: "La semaine est presque finie — que reste-t-il à faire ?",
        g10: "Terminez l’essentiel, puis profitez de votre week-end."
      },
      saturday: {
        g1: "Coder un samedi ? Vous devez vraiment aimer ça.",
        g2: "C’est l’heure du projet du week-end — le plus amusant.",
        g3: "Ambiance samedi : pas de délais, que de la passion.",
        g4: "Le week-end appartient aux projets perso.",
        g5: "Séance de création décontractée du samedi.",
        g6: "Pas de stand-up, pas de sprint — juste construire.",
        g7: "Samedi : le jour où vous construisez ce que vous voulez vraiment.",
        g8: "Mode guerrier du week-end enclenché.",
        g9: "Aucune urgence aujourd’hui. Qu’est-ce qui vous intrigue ?",
        g10: "Le samedi, on s’occupe de ce qu’on remet à plus tard."
      },
      sunday: {
        g1: "Préparation du dimanche soir ou jeu du dimanche matin ?",
        g2: "Dimanche paresseux avec une pincée de productivité.",
        g3: "Dimanche : parfait pour explorer de nouvelles idées.",
        g4: "Coder un jour de repos, ça a une autre saveur.",
        g5: "Une douce séance dominicale vous attend.",
        g6: "Dimanche — le jour de la création réfléchie.",
        g7: "Rechargez et réfléchissez. Ou codez à fond. À vous de voir.",
        g8: "La sérénité du dimanche rencontre l’étincelle créative.",
        g9: "Un dimanche tranquille se prête aux grandes idées.",
        g10: "Prenez votre temps. Nous pouvons commencer par quelque chose de simple."
      }
    }
  },
  "zh-Hans": {
    spaces: {
      code: {
        label: "代码",
        subtitle: "打开一个项目，一起构建它。"
      },
      chat: {
        label: "聊天",
        subtitle: "随便问，无需项目。"
      },
      design: {
        label: "设计",
        subtitle: "网站、演示文稿和原型，附带实时预览。"
      }
    },
    recent: "最近",
    recentSubtitle: "你最近的空间，无需翻箱倒柜。",
    emptyTitle: "这里还没有内容。",
    emptyText: "打开一个好项目，这里就会变成你温馨的小小启动架。",
    card: {
      label: "{{label}}：{{subtitle}}",
      labelLastUsed: "{{label}}：{{subtitle}}，上次使用",
      opening: "正在打开…",
      lastUsed: "上次使用"
    },
    recentRow: {
      open: "打开 {{name}}",
      openKind: "打开 {{name}}，{{kind}}",
      actions: "{{name}} 的操作",
      remove: "从最近使用中移除"
    },
    codeStart: {
      title: "我们要构建什么？",
      chooseFolder: "选择文件夹…",
      folderChip: "文件夹：{{name}}",
      needsFolder: "Mokun 在项目文件夹中工作，先选择一个文件夹再开始。",
      placeholder: "描述要构建、修复或讲解的内容",
      recentFolders: "最近的文件夹"
    },
    greetingNamed: {
      morning: "早上好，{{name}}。",
      afternoon: "下午好，{{name}}。",
      evening: "晚上好，{{name}}。",
      night: "还没睡吗，{{name}}？"
    },
    greetings: {
      earlyMorning: {
        g1: "早起的鸟儿写出最好的代码。",
        g2: "先来杯咖啡，再施展魔法。",
        g3: "黎明时分——一起安静地做点好东西吧。",
        g4: "趁收件箱还没塞满，先创造点什么。",
        g5: "清新的早晨，清新的想法。",
        g6: "你起得真早。让这一天物有所值吧。",
        g7: "世界还在沉睡，正是专注的好时光。",
        g8: "清晨的清醒是一种超能力。",
        g9: "起床，伸个懒腰，发布上线。",
        g10: "没有什么比日出时的提交更惬意。",
        g11: "新しい一日を、穏やかに始めましょう。",
        g12: "朝の光とともに、最初のひらめきを。",
        g13: "ひと息ついて。今日という一日は、これから始まります。"
      },
      morning: {
        g1: "早上好！今天我们做点什么？",
        g2: "新的一天才刚开始，充满可能。",
        g3: "早晨的劲头——趁热打铁吧。",
        g4: "晴朗的天空，清醒的头脑，清爽的代码。",
        g5: "新的一天，新的功能等你构想。",
        g6: "让今天既高效又有趣。",
        g7: "向你和你的代码库道声早安。",
        g8: "早！是时候把想法变成现实了。",
        g9: "太阳升起来了，我们也起来了。",
        g10: "崭新的开始在等着你。",
        g11: "一日はまだ始まったばかり。どこから始めましょうか。",
        g12: "淹れたてのコーヒー、まっさらなページ。",
        g13: "今日のやることリストを、ひとつずつ片付けましょう。"
      },
      midday: {
        g1: "午间状态检查——还精力充沛吗？",
        g2: "午餐时间的能量，继续交付吧。",
        g3: "已经中午了？埋头创造时，时间过得真快。",
        g4: "一天过半，潜力无限。",
        g5: "阳光正好，效率正高。",
        g6: "中午适合放手干大事。",
        g7: "一起冲过这个下午吧。",
        g8: "刚吃完午饭？把这股劲用起来。",
        g9: "太阳高照，士气高涨。",
        g10: "正是深度专注的好时候。",
        g11: "一日の折り返し。調子はどうですか。",
        g12: "難しいところに取りかかるなら、今がちょうどいい頃合い。",
        g13: "ひと休みして、また続きから。"
      },
      afternoon: {
        g1: "下午的好时光，一起完成点了不起的东西。",
        g2: "下午这段路——你的第二股劲儿就要来了。",
        g3: "黄金时刻，写黄金代码。",
        g4: "天还亮着，还来得及发布。",
        g5: "下午问候——有什么可以帮你的？",
        g6: "好好利用这几个小时吧。",
        g7: "下午其实是最有创造力的时候。",
        g8: "准备收工？还是准备冲刺？",
        g9: "下午茶时间，也是敲代码时间。",
        g10: "傍晚的魔法即将上线。",
        g11: "午後は、始めたことを仕上げるのにぴったりの時間。",
        g12: "ひとつずつ進めましょう。次は何にしますか。",
        g13: "何かを終わらせる時間は、まだたっぷりあります。"
      },
      evening: {
        g1: "晚上好！准备收工，还是刚要开工？",
        g2: "晚间时段已解锁。",
        g3: "安静的时光最适合创造。",
        g4: "伴着日落写代码——颇有几分诗意。",
        g5: "晚间模式：惬意又高效。",
        g6: "一天渐渐安静下来，但想法从不休息。",
        g7: "让今天再多成就一件好事吧。",
        g8: "夜晚，正是业余项目焕发生机的时候。",
        g9: "点上蜡烛，打开编辑器，开始吧。",
        g10: "最好的功能都是晚饭后写出来的。",
        g11: "静かな夜は、いいアイデアが生まれる時間。",
        g12: "今日の仕事はひと段落。まだ試したいことはありますか。",
        g13: "ゆっくりどうぞ。夜はまだ長いです。"
      },
      lateNight: {
        g1: "夜猫子模式已开启。",
        g2: "熬夜了？代码不会评判你。",
        g3: "优雅地挑灯夜战。",
        g4: "世界入睡时，创造者醒着做梦。",
        g5: "夜班能量——安静而强大。",
        g6: "星星出来了，你的创造力也来了。",
        g7: "漫漫长夜，成就伟大。",
        g8: "嘘，现在只剩我们和编译器了。",
        g9: "夜间编程是一门艺术。",
        g10: "月亮也为你的投入点赞。",
        g11: "静かな時間、澄んだ頭。",
        g12: "まだ起きていますか。いい時間にしましょう。",
        g13: "家の中は静か。この時間を大切に使いましょう。"
      },
      deepNight: {
        g1: "已经很晚了。确定吗？那就开始吧。",
        g2: "最深的夜，写出最大胆的代码。",
        g3: "深夜了？传奇就在此刻诞生。",
        g4: "别人还在做梦，你已经在行动。",
        g5: "部署前的夜最黑暗。",
        g6: "没有干扰，没有会议，只有心流。",
        g7: "这么晚还没睡？一定很重要。一起搞定它。",
        g8: "夜深了，我陪你。",
        g9: "真夜中の時間は、自分だけのもの。",
        g10: "眠れませんか。この時間を有効に使いましょう。",
        g11: "静かで、暗くて、集中できる時間。"
      },
      monday: {
        g1: "周一！全新开始，满满能量。",
        g2: "新的一周，新的目标。",
        g3: "周一可不是我们的对手。",
        g4: "一周从现在开始，先定个基调。",
        g5: "周一动力：你来了，就已经成功了一半。",
        g6: "一周的第一天——许多提交中的第一个。",
        g7: "周一属于大胆的开始。",
        g8: "让这个周一过得像周五一样轻松。",
        g9: "新しい週、まっさらなページ。",
        g10: "小さく始めて、力強く締めくくる。"
      },
      friday: {
        g1: "周五啦！发布上线，享受周末。",
        g2: "终于周五了——休息前再冲一把。",
        g3: "周五模式：快速发布，什么都别弄坏。",
        g4: "快到周末了，漂亮收尾吧。",
        g5: "周五部署？真勇敢，佩服。",
        g6: "给这一周来个漂亮的收尾。",
        g7: "周五心情：乐观，还有咖啡因加持。",
        g8: "完美收官——这个周末是你应得的。",
        g9: "今週もあと少し。やり残しはありますか。",
        g10: "大事なことを終えて、週末を楽しみましょう。"
      },
      saturday: {
        g1: "周六还在写代码？你是真的热爱。",
        g2: "周末项目时间——好玩的那种。",
        g3: "周六氛围：没有截止日期，只有热情。",
        g4: "周末属于业余项目。",
        g5: "轻松的周六创作时光。",
        g6: "没有站会，没有冲刺——只管创造。",
        g7: "周六：做你真正想做的东西的日子。",
        g8: "周末战士模式已启动。",
        g9: "今日は急ぐ必要はありません。気になることは何ですか。",
        g10: "土曜日は、先延ばしにしていたことのための日。"
      },
      sunday: {
        g1: "周日晚上做准备，还是周日早上随便玩玩？",
        g2: "慵懒的周日，加一点点效率。",
        g3: "周日：最适合探索新想法。",
        g4: "休息日写代码，感觉就是不一样。",
        g5: "一段轻松的周日时光在等你。",
        g6: "周日——用心创造的日子。",
        g7: "充电、反思，或者放飞自我写代码。你来决定。",
        g8: "周日的宁静遇上创意的火花。",
        g9: "のんびりした日曜日は、大きなアイデアにぴったり。",
        g10: "気楽にいきましょう。まずは小さなことから。"
      }
    }
  },
  ja: {
    spaces: {
      code: {
        label: "コード",
        subtitle: "プロジェクトを開いて、一緒に作りましょう。"
      },
      chat: {
        label: "チャット",
        subtitle: "プロジェクトなしで、何でも聞けます。"
      },
      design: {
        label: "デザイン",
        subtitle: "サイト、スライド、プロトタイプをライブプレビューで。"
      }
    },
    recent: "最近使った項目",
    recentSubtitle: "最近使ったスペースを、探し回らずに。",
    emptyTitle: "まだ何もありません。",
    emptyText: "プロジェクトをひとつ開くと、ここが居心地のいいスタート棚になります。",
    card: {
      label: "{{label}}：{{subtitle}}",
      labelLastUsed: "{{label}}：{{subtitle}}、前回使用",
      opening: "開いています…",
      lastUsed: "前回使用"
    },
    recentRow: {
      open: "{{name}} を開く",
      openKind: "{{name}} を開く（{{kind}}）",
      actions: "{{name}} の操作",
      remove: "最近使った項目から削除"
    },
    codeStart: {
      title: "何を作りますか？",
      chooseFolder: "フォルダを選択…",
      folderChip: "フォルダ：{{name}}",
      needsFolder: "Mokun はプロジェクトのフォルダで作業します。フォルダを選ぶと始められます。",
      placeholder: "作りたいもの、直したいこと、知りたいことを入力",
      recentFolders: "最近のフォルダ"
    },
    greetingNamed: {
      morning: "おはようございます、{{name}}さん。",
      afternoon: "こんにちは、{{name}}さん。",
      evening: "こんばんは、{{name}}さん。",
      night: "遅くまでお疲れさまです、{{name}}さん。"
    },
    greetings: {
      earlyMorning: {
        g1: "早起きは最高のコードの徳。",
        g2: "まずはコーヒー、それから魔法を。",
        g3: "夜明けの時間。静かに良いものを作りましょう。",
        g4: "受信箱が埋まる前に、作りましょう。",
        g5: "爽やかな朝に、新しいアイデアを。",
        g6: "早起きですね。有意義な時間にしましょう。",
        g7: "世界はまだ眠っています。集中するには最高の時間です。",
        g8: "朝の冴えた頭はスーパーパワーです。",
        g9: "起きて、伸びをして、リリース。",
        g10: "朝日の中のコミットは格別です。",
        g11: "从容地开启崭新的一天。",
        g12: "晨光初现，灵感乍起。",
        g13: "深吸一口气，今天由你做主。"
      },
      morning: {
        g1: "おはようございます！今日は何を作りましょう？",
        g2: "一日は始まったばかり。可能性に満ちています。",
        g3: "朝の勢いに乗っていきましょう。",
        g4: "晴れた空、澄んだ頭、きれいなコード。",
        g5: "新しい一日、新しい機能を思い描きましょう。",
        g6: "今日を生産的で楽しい一日にしましょう。",
        g7: "コードベースともども、素敵な朝を。",
        g8: "おはようございます！アイデアを形にする時間です。",
        g9: "太陽が昇りました。私たちも始めましょう。",
        g10: "新しいスタートが待っています。",
        g11: "今天还很长，从哪里开始呢？",
        g12: "一杯热咖啡，一页新篇章。",
        g13: "把今天的待办清单，一项项变成已完成。"
      },
      midday: {
        g1: "お昼のチェックです。まだまだ絶好調ですか？",
        g2: "ランチタイムのエネルギーで、リリースを続けましょう。",
        g3: "もうお昼？ものづくりをしていると時間が経つのは早いですね。",
        g4: "一日の半分が終わり、可能性はまだ無限大。",
        g5: "日差しも生産性もピークです。",
        g6: "お昼は大きな挑戦にぴったりです。",
        g7: "午後も一緒に乗り切りましょう。",
        g8: "お昼ごはんの後ですか？そのエネルギーを活かしましょう。",
        g9: "太陽も士気も高いですね。",
        g10: "じっくり集中するには最適な時間です。",
        g11: "一天过半了，进展如何？",
        g12: "现在正适合啃下最棘手的部分。",
        g13: "先歇口气，再接着来。"
      },
      afternoon: {
        g1: "午後のひととき。素晴らしいものを仕上げましょう。",
        g2: "午後のひと踏ん張り。セカンドウィンドが待っています。",
        g3: "ゴールデンアワーに、極上のコードを。",
        g4: "まだ明るいうちに、リリースの時間はあります。",
        g5: "午後のチェックインです。何をお手伝いしましょうか？",
        g6: "この時間を最大限に活かしましょう。",
        g7: "実は午後がいちばんクリエイティブな時間です。",
        g8: "そろそろ一息？それともスプリントに向けて加速？",
        g9: "ティータイムはタイピングタイム。",
        g10: "夕方の魔法がもうすぐやってきます。",
        g11: "下午正适合把开了头的事做完。",
        g12: "一件一件来。下一件是什么？",
        g13: "还有足够的时间做成点什么。"
      },
      evening: {
        g1: "こんばんは！ひと息つきますか、それともこれからですか？",
        g2: "夜のセッション、解禁です。",
        g3: "静かな時間こそ、創作に最適です。",
        g4: "夕暮れのコーディングには、どこか詩的なものがあります。",
        g5: "夜モード：くつろぎつつ、はかどります。",
        g6: "一日は落ち着いても、アイデアは眠りません。",
        g7: "今日のうちに、もうひとつ素晴らしいものを。",
        g8: "夜。サイドプロジェクトが動き出す時間です。",
        g9: "キャンドルを灯して、エディタを開いて、始めましょう。",
        g10: "最高の機能は夕食の後に書かれるものです。",
        g11: "安静的夜晚，最适合好点子。",
        g12: "今天的活儿忙完了，还有什么想探索的吗？",
        g13: "坐下来慢慢聊，今晚时间充裕。"
      },
      lateNight: {
        g1: "夜ふかしモード、起動。",
        g2: "夜遅くですか？コードは何も言いません。",
        g3: "スタイリッシュに夜なべ中。",
        g4: "世界が眠るとき、作り手は目を開けたまま夢を見ます。",
        g5: "夜勤のエネルギー。静かで力強い。",
        g6: "星が出ています。創造力も。",
        g7: "長い夜が素晴らしいものを生み出します。",
        g8: "しーっ。今はもう、私たちとコンパイラだけです。",
        g9: "夜のコーディングはひとつの芸術です。",
        g10: "月もその熱意を認めています。",
        g11: "夜深人静，头脑清醒。",
        g12: "还没睡？那就好好利用这段时间。",
        g13: "四下安静，正好好好用上。"
      },
      deepNight: {
        g1: "もうかなり遅い時間です。本当に？では、始めましょう。",
        g2: "最も深い時間が、最も大胆なコードを生みます。",
        g3: "真夜中？伝説はこの時間に生まれます。",
        g4: "みんなが夢を見ている間に、手を動かしている人がいます。",
        g5: "デプロイ前の夜がいちばん暗いのです。",
        g6: "邪魔もなく、会議もなく、ただフローだけ。",
        g7: "こんな時間まで起きているなんて、きっと大事なことですね。やり遂げましょう。",
        g8: "真夜中も真夜中。お付き合いします。",
        g9: "深夜的时光，全属于你。",
        g10: "睡不着？那就把时间用起来。",
        g11: "安静、昏暗，最适合专注。"
      },
      monday: {
        g1: "月曜日！まっさらな気持ちで、新しいエネルギーを。",
        g2: "新しい一週間、新しい成果を目指しましょう。",
        g3: "月曜日なんて、私たちの敵ではありません。",
        g4: "一週間の始まりです。いい流れを作りましょう。",
        g5: "月曜日のモチベーション：来ただけで半分は勝ったようなものです。",
        g6: "週の始まり。たくさんのコミットの最初の一つです。",
        g7: "月曜日は大胆なスタートのためにあります。",
        g8: "この月曜日を金曜日みたいな気分にしましょう。",
        g9: "新的一周，崭新的一页。",
        g10: "从小处着手，漂亮收尾。"
      },
      friday: {
        g1: "金曜日！リリースして週末を楽しみましょう。",
        g2: "やっと金曜日。休む前にもうひと頑張り。",
        g3: "金曜モード：素早くリリース、何も壊さない。",
        g4: "もうすぐ週末。いい形で締めくくりましょう。",
        g5: "金曜にデプロイ？勇気ありますね。尊敬します。",
        g6: "華やかに一週間を締めくくりましょう。",
        g7: "金曜の気分：前向きで、カフェインたっぷり。",
        g8: "きれいに仕上げましょう。週末を楽しむ資格は十分です。",
        g9: "这周快结束了，还剩什么没做？",
        g10: "先做完要紧的事，再好好享受周末。"
      },
      saturday: {
        g1: "土曜日にコーディング？本当に好きなんですね。",
        g2: "週末プロジェクトの時間です。楽しいほうの。",
        g3: "土曜日の気分：締め切りなし、情熱だけ。",
        g4: "週末はサイドプロジェクトのためにあります。",
        g5: "気楽な土曜日の創作タイム。",
        g6: "朝会もスプリントもなし。ただ作るだけ。",
        g7: "土曜日は、本当に作りたいものを作る日です。",
        g8: "週末の戦士モード、始動。",
        g9: "今天不用赶。你对什么好奇？",
        g10: "周六，留给那些一直拖着没做的事。"
      },
      sunday: {
        g1: "日曜の夜の準備？それとも日曜の朝のお楽しみ？",
        g2: "のんびり日曜日に、少しだけ生産性を。",
        g3: "日曜日は新しいアイデアを探るのにぴったりです。",
        g4: "休日のコーディングはひと味違います。",
        g5: "穏やかな日曜日のセッションが待っています。",
        g6: "日曜日は、じっくり考えて作る日です。",
        g7: "充電して振り返るもよし、思い切りコードを書くもよし。お任せします。",
        g8: "日曜日の静けさと、創造の火花。",
        g9: "悠闲的周日，最适合酝酿大想法。",
        g10: "放轻松，我们可以从小事开始。"
      }
    }
  }
};
