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
    placeholder: "Describe what to build, fix or explain"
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
        subtitle: "Öffne ein Projekt und arbeite gemeinsam am Code."
      },
      chat: {
        label: "Chat",
        subtitle: "Frage alles – ganz ohne Projekt."
      },
      design: {
        label: "Design",
        subtitle: "Websites, Präsentationen und Prototypen mit Live-Vorschau."
      }
    },
    recent: "Zuletzt verwendet",
    recentSubtitle: "Deine letzten Bereiche – ohne langes Suchen.",
    emptyTitle: "Noch nichts hier.",
    emptyText: "Öffne ein Projekt, und deine wichtigsten Anlaufstellen sammeln sich hier.",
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
      placeholder: "Beschreibe, was gebaut, repariert oder erklärt werden soll"
    },
    greetingNamed: {
      morning: "Guten Morgen, {{name}}.",
      afternoon: "Guten Tag, {{name}}.",
      evening: "Guten Abend, {{name}}.",
      night: "Noch wach, {{name}}?"
    },
    greetings: {
      earlyMorning: {
        g1: "Morgenstund hat sauberen Code im Mund.",
        g2: "Erst Kaffee, dann Magie.",
        g3: "Frühschicht – bauen wir in Ruhe etwas richtig Gutes.",
        g4: "Bevor das Postfach überläuft, legen wir los.",
        g5: "Frischer Morgen, frische Ideen.",
        g6: "Schon so früh wach? Machen wir was Gutes draus.",
        g7: "Draußen schläft noch alles – perfekt, um in Ruhe zu denken.",
        g8: "Ein klarer Kopf am Morgen ist Gold wert.",
        g9: "Aufstehen, strecken, releasen.",
        g10: "Nichts geht über den ersten Commit bei Sonnenaufgang.",
        g11: "Ein ruhiger Start in einen neuen Tag.",
        g12: "Erstes Licht, erste gute Idee.",
        g13: "Kurz durchatmen – der Tag gehört dir."
      },
      morning: {
        g1: "Guten Morgen! Was bauen wir heute?",
        g2: "Der Tag liegt noch ganz vor uns – alles ist drin.",
        g3: "Guter Schwung am Morgen – nehmen wir ihn mit.",
        g4: "Klarer Himmel, klarer Kopf, sauberer Code.",
        g5: "Neuer Tag, neue Ideen für starke Features.",
        g6: "Machen wir heute richtig was weiter – und haben Spaß dabei.",
        g7: "Guten Morgen an dich und dein Projekt.",
        g8: "Guten Morgen! Zeit, aus Ideen etwas Greifbares zu machen.",
        g9: "Die Sonne ist da – los geht’s.",
        g10: "Ein frischer Start wartet auf dich.",
        g11: "Der Tag hat noch viel vor sich. Wo fangen wir an?",
        g12: "Frischer Kaffee, leeres Blatt.",
        g13: "Haken wir heute eins nach dem anderen ab."
      },
      midday: {
        g1: "Kurzer Mittagscheck – läuft’s noch rund?",
        g2: "Frisch gestärkt aus der Mittagspause – weiter geht’s ans Release.",
        g3: "Schon Mittag? Beim Entwickeln fliegt die Zeit einfach.",
        g4: "Der halbe Tag ist geschafft – und noch jede Menge möglich.",
        g5: "Mittagshoch – beste Zeit, etwas voranzubringen.",
        g6: "Mittags ist der beste Moment für die großen Brocken.",
        g7: "Packen wir den Nachmittag gemeinsam an.",
        g8: "Frisch nach dem Mittagessen? Nutzen wir den Schwung.",
        g9: "Die Sonne steht hoch – und die Stimmung passt dazu.",
        g10: "Genau die richtige Zeit für ungestörtes Arbeiten.",
        g11: "Halbzeit – wie läuft’s bisher?",
        g12: "Ein guter Moment für den kniffligen Teil.",
        g13: "Kurz durchatmen, dann machen wir weiter."
      },
      afternoon: {
        g1: "Nachmittagsruhe – bringen wir heute noch etwas Schönes zu Ende.",
        g2: "Nachmittagstief? Gleich kommt der zweite Schwung.",
        g3: "Goldene Stunde für sauberen Code.",
        g4: "Noch ist es hell – reicht locker noch für ein Release.",
        g5: "Hallo am Nachmittag – wobei kann ich dir helfen?",
        g6: "Nutzen wir den Nachmittag gut.",
        g7: "Am Nachmittag kommen oft die besten Ideen.",
        g8: "Langsam Feierabend – oder noch Anlauf für einen Sprint?",
        g9: "Kaffee oder Tee daneben – und rein in die Tasten.",
        g10: "Am späten Nachmittag klappt oft mehr, als man denkt.",
        g11: "Der Nachmittag ist ideal, um Angefangenes rund zu machen.",
        g12: "Eins nach dem anderen. Was steht als Nächstes an?",
        g13: "Es bleibt noch genug Zeit, etwas Gutes fertigzubekommen."
      },
      evening: {
        g1: "Guten Abend! Ruhig ausklingen lassen oder erst richtig loslegen?",
        g2: "Abend-Session eröffnet.",
        g3: "In den ruhigen Abendstunden entstehen oft die besten Ideen.",
        g4: "Coden zum Sonnenuntergang – das hat was.",
        g5: "Abendstimmung: entspannt und trotzdem im Flow.",
        g6: "Der Tag wird ruhiger – die guten Gedanken kommen jetzt erst.",
        g7: "Machen wir heute Abend noch eine gute Sache rund.",
        g8: "Abends erwachen die besten Nebenprojekte zum Leben.",
        g9: "Warmes Licht an, Editor offen – kann losgehen.",
        g10: "Die besten Features entstehen nach dem Abendessen.",
        g11: "Ein ruhiger Abend ist die beste Zeit für gute Gedanken.",
        g12: "Der Tag ist geschafft. Worüber möchtest du noch nachdenken?",
        g13: "Mache es dir bequem – wir haben den ganzen Abend Zeit."
      },
      lateNight: {
        g1: "Nachteulen-Schicht eröffnet.",
        g2: "Spät geworden? Dem Code ist die Uhrzeit egal.",
        g3: "Späte Stunde, angenehme Ruhe.",
        g4: "Wenn alle schlafen, entstehen die kühnsten Projekte.",
        g5: "Späte Ruhe, voller Fokus.",
        g6: "Draußen funkeln die Sterne – und drinnen die Ideen.",
        g7: "In langen Nächten entsteht oft etwas richtig Starkes.",
        g8: "Psst – jetzt sind nur noch wir und der Compiler wach.",
        g9: "Nächtliches Coden ist eine Kunst für sich.",
        g10: "Sogar der Mond staunt über deine Ausdauer.",
        g11: "Stille Stunden, klarer Kopf.",
        g12: "Noch wach? Dann machen wir was Gutes draus.",
        g13: "Alles ist still – nutzen wir die Ruhe."
      },
      deepNight: {
        g1: "Ganz schön spät – sicher? Na gut, ich bin bereit.",
        g2: "Zu später Stunde entsteht oft der mutigste Code.",
        g3: "Mitten in der Nacht? Genau dann entstehen Legenden.",
        g4: "Alle anderen schlafen – du schaffst Fakten.",
        g5: "Am dunkelsten ist die Nacht immer kurz vorm Deploy.",
        g6: "Keine Termine, keine Ablenkung – einfach ungestört im Flow.",
        g7: "So spät noch wach? Dann ist es wichtig – bringen wir’s über die Bühne.",
        g8: "Ganz schön spät – ich bin noch wach.",
        g9: "Die ruhigen Stunden nach Mitternacht gehören ganz dir.",
        g10: "Kannst du nicht schlafen? Machen wir was Sinnvolles aus der Zeit.",
        g11: "Still, dunkel, glasklarer Fokus."
      },
      monday: {
        g1: "Montag – frischer Start, neue Energie.",
        g2: "Neue Woche, neue Ziele.",
        g3: "Diesen Montag stecken wir locker weg.",
        g4: "Die Woche startet jetzt – legen wir gut vor.",
        g5: "Montagsmotivation: Du bist da – das ist schon die halbe Miete.",
        g6: "Montag – Zeit für den ersten Commit der Woche.",
        g7: "Montage sind wie gemacht für gute Anfänge.",
        g8: "Machen wir diesen Montag so angenehm wie einen Freitag.",
        g9: "Neue Woche, leeres Blatt.",
        g10: "Klein anfangen, stark abschließen."
      },
      friday: {
        g1: "Freitag! Raus damit und ab ins Wochenende.",
        g2: "Endlich Freitag – noch ein letzter Push vorm Wochenende.",
        g3: "Freitagsregel: zügig releasen, nichts kaputtmachen.",
        g4: "Fast Wochenende – beenden wir die Woche richtig gut.",
        g5: "Freitags deployen? Mutig – meinen Respekt hast du.",
        g6: "Runden wir die Woche mit Schwung ab.",
        g7: "Freitagslaune: optimistisch und bestens versorgt mit Kaffee.",
        g8: "Bringen wir’s sauber zu Ende – das Wochenende hast du dir verdient.",
        g9: "Die Woche ist fast geschafft – was steht noch an?",
        g10: "Das Wichtigste noch fertigmachen, und dann ab ins Wochenende."
      },
      saturday: {
        g1: "Samstags coden? Du machst das wirklich aus Leidenschaft.",
        g2: "Zeit für ein Wochenendprojekt – eins, das wirklich Spaß macht.",
        g3: "Samstagsgefühl: kein Zeitdruck, nur Lust am Machen.",
        g4: "Das Wochenende gehört den Herzensprojekten.",
        g5: "Ganz entspannt am Samstag etwas ausprobieren.",
        g6: "Keine Standups, keine Sprints – einfach frei drauf losbauen.",
        g7: "Samstag – endlich Zeit für das, was du wirklich bauen willst.",
        g8: "Wochenend-Projektmodus: voll im Element.",
        g9: "Heute ohne Eile. Worauf bist du neugierig?",
        g10: "Samstag ist perfekt für die Dinge, die sonst liegen bleiben."
      },
      sunday: {
        g1: "Wochenstart vorbereiten oder einfach entspannt stöbern?",
        g2: "Entspannter Sonntag – mit genau der richtigen Prise Tatendrang.",
        g3: "Sonntag – wie gemacht, um neue Ideen zu entdecken.",
        g4: "Am Sonntag ohne Druck coden fühlt sich einfach anders an.",
        g5: "Ein entspannter Sonntag wartet auf dich.",
        g6: "Sonntag – Zeit, in Ruhe etwas Durchdachtes zu entwickeln.",
        g7: "Auftanken und durchatmen – oder einfach drauflos coden. Ganz wie du magst.",
        g8: "Sonntagsruhe und ein guter Gedanke – beste Mischung.",
        g9: "Ein gemütlicher Sonntag ist genau richtig für große Ideen.",
        g10: "Ganz entspannt – wir können auch mit etwas Kleinem anfangen."
      }
    }
  },
  es: {
    spaces: {
      code: {
        label: "Código",
        subtitle: "Abre un proyecto y trabajemos juntos en él."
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
    recentSubtitle: "Tus últimos espacios, sin tener que buscarlos.",
    emptyTitle: "Aún no hay nada.",
    emptyText: "Abre un proyecto y aquí tendrás siempre a mano tus accesos rápidos.",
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
      placeholder: "Describe qué construir, arreglar o explicar"
    },
    greetingNamed: {
      morning: "Buenos días, {{name}}.",
      afternoon: "Buenas tardes, {{name}}.",
      evening: "Buenas noches, {{name}}.",
      night: "¿Aún por aquí, {{name}}?"
    },
    greetings: {
      earlyMorning: {
        g1: "Al que madruga, el código le ayuda.",
        g2: "Primero el café, después la magia.",
        g3: "A primera hora del alba: construyamos algo sereno y sólido.",
        g4: "Antes de que se llene el correo, avancemos en lo importante.",
        g5: "Mañana fresca, ideas nuevas.",
        g6: "Madrugaste hoy. Que valga la pena.",
        g7: "El mundo aún duerme. El mejor momento para concentrarse.",
        g8: "La claridad de la mañana vale oro.",
        g9: "Despierta, estírate y a lanzar.",
        g10: "Nada como un buen commit al amanecer.",
        g11: "Un comienzo tranquilo para un día nuevo.",
        g12: "Primera luz, primera idea.",
        g13: "Respira hondo. El día es tuyo."
      },
      morning: {
        g1: "¡Buenos días! ¿Qué construimos hoy?",
        g2: "El día recién empieza y está lleno de posibilidades.",
        g3: "Buen ritmo de mañana: aprovechémoslo.",
        g4: "Cielo despejado, mente clara, código limpio.",
        g5: "Nuevo día, nuevas funciones por diseñar.",
        g6: "Que hoy sea un día productivo y ameno.",
        g7: "Muy buenos días para ti y tu código.",
        g8: "¡Buenos días! Hora de dar forma a tus ideas.",
        g9: "Ya salió el sol, y aquí estamos.",
        g10: "Te espera un nuevo comienzo.",
        g11: "Queda mucho día por delante. ¿Por dónde empezamos?",
        g12: "Café recién hecho, página en blanco.",
        g13: "Vayamos tachando la lista de hoy poco a poco."
      },
      midday: {
        g1: "Pausa de mediodía: ¿cómo va el ritmo?",
        g2: "Energía tras el almuerzo. Sigamos lanzando.",
        g3: "¿Ya es mediodía? El tiempo vuela cuando estás construyendo.",
        g4: "Medio día avanzado y aún queda mucho por lograr.",
        g5: "Pleno mediodía, plena concentración.",
        g6: "El mediodía es ideal para los retos grandes.",
        g7: "Encaremos juntos la tarde.",
        g8: "¿Después de almorzar? Aprovechemos ese impulso.",
        g9: "El sol está alto y el ánimo también.",
        g10: "Buen momento para concentrarse a fondo.",
        g11: "A mitad del día. ¿Cómo va todo?",
        g12: "Buen momento para resolver la parte difícil.",
        g13: "Tómate un respiro y seguimos cuando quieras."
      },
      afternoon: {
        g1: "Buen ritmo de tarde. Terminemos algo que valga la pena.",
        g2: "En la recta de la tarde suele llegar el segundo impulso.",
        g3: "Hora dorada para escribir código de oro.",
        g4: "Aún hay luz de sobra para publicar hoy.",
        g5: "Buenas tardes. ¿En qué te ayudo ahora?",
        g6: "Aprovechemos bien estas horas.",
        g7: "La tarde suele ser, sin hacer ruido, el momento más creativo.",
        g8: "¿Cerrando el día o tomando impulso para un último sprint?",
        g9: "Un café a mano y a picar código.",
        g10: "El final de la tarde trae buenas sorpresas.",
        g11: "La tarde es perfecta para terminar lo que empezaste.",
        g12: "Una cosa a la vez. ¿Qué toca ahora?",
        g13: "Aún hay tiempo de sobra para sacar algo adelante."
      },
      evening: {
        g1: "¡Buenas noches! ¿Cerrando el día o apenas entrando en calor?",
        g2: "Sesión nocturna en marcha.",
        g3: "Las horas tranquilas son las mejores para crear.",
        g4: "Programar al atardecer tiene su encanto.",
        g5: "Plan de noche: tranquilo pero productivo.",
        g6: "El día se apaga, pero las buenas ideas siguen despiertas.",
        g7: "Saquémosle algo más de provecho al día de hoy.",
        g8: "Por la noche es cuando los proyectos personales cobran vida.",
        g9: "Luz cálida, editor abierto y a programar.",
        g10: "Las mejores funciones suelen nacer después de cenar.",
        g11: "Una noche tranquila invita a las buenas ideas.",
        g12: "Terminó la jornada. ¿Algo más que quieras explorar?",
        g13: "Ponte cómodo: tenemos toda la noche por delante."
      },
      lateNight: {
        g1: "Turno de trasnochadores en marcha.",
        g2: "¿Trasnochando? El código no mira el reloj.",
        g3: "Trasnochando, pero con buena compañía.",
        g4: "Mientras todos duermen, quienes crean siguen imaginando.",
        g5: "La calma de la noche da una concentración especial.",
        g6: "Salieron las estrellas, y con ellas tus ideas.",
        g7: "De las noches largas suelen salir grandes cosas.",
        g8: "Shhh. Ahora solo quedamos nosotros y el compilador.",
        g9: "Programar de madrugada tiene algo de arte.",
        g10: "Hasta la luna admira tu constancia.",
        g11: "Horas tranquilas, mente despejada.",
        g12: "¿Todavía por aquí? Aprovechemos el rato.",
        g13: "Todo está en silencio. Aprovechemos esta calma."
      },
      deepNight: {
        g1: "Es tardísimo. ¿En serio seguimos? Vamos, pues.",
        g2: "De las horas más tardías nace el código más audaz.",
        g3: "¿A estas horas de la madrugada? Así nacen las leyendas.",
        g4: "El resto duerme; tú estás creando.",
        g5: "La noche siempre es más oscura justo antes del deploy.",
        g6: "Sin reuniones ni interrupciones, pura concentración.",
        g7: "¿Sin dormir a estas horas? Debe ser importante. Vamos con ello.",
        g8: "Madrugada profunda. Aquí estoy contigo.",
        g9: "La calma de la madrugada es toda tuya.",
        g10: "¿Sin sueño? Aprovechemos este rato.",
        g11: "Silencio, noche y calma para concentrarse."
      },
      monday: {
        g1: "¡Lunes! Semana nueva, energía nueva.",
        g2: "Nueva semana, nuevos logros por delante.",
        g3: "A este lunes le ganamos fácil.",
        g4: "Empieza la semana. Marquemos un buen ritmo.",
        g5: "Motivación de lunes: ya empezaste, y eso es medio camino.",
        g6: "Primer día de la semana: el primer commit de muchos.",
        g7: "Los lunes están hechos para empezar con ganas.",
        g8: "Hagamos que este lunes se sienta tan ligero como un viernes.",
        g9: "Semana nueva, página en blanco.",
        g10: "Empieza con algo pequeño, termina con fuerza."
      },
      friday: {
        g1: "¡Viernes! A lanzar y a disfrutar el fin de semana.",
        g2: "¡Por fin viernes! Un último push antes de descansar.",
        g3: "Regla de viernes: lanzar ágil y sin romper nada.",
        g4: "Casi fin de semana. Cerremos la semana con broche de oro.",
        g5: "¿Desplegar en viernes? Qué valentía, mis respetos.",
        g6: "Despidamos la semana con buen ritmo.",
        g7: "Ánimo de viernes: optimista y con café en mano.",
        g8: "Ciérralo bien: te ganaste el fin de semana.",
        g9: "La semana ya casi termina. ¿Qué queda pendiente?",
        g10: "Termina lo importante y disfruta tu fin de semana."
      },
      saturday: {
        g1: "¿Programando en sábado? Se nota que te apasiona.",
        g2: "Tiempo de fin de semana para algo que de verdad disfrutes.",
        g3: "Ritmo de sábado: sin prisas ni plazos, solo ganas.",
        g4: "El fin de semana pertenece a los proyectos personales.",
        g5: "Sábado tranquilo para crear a tu ritmo.",
        g6: "Sin reuniones ni sprints: solo construir a gusto.",
        g7: "Sábado: el día para construir lo que de verdad te ilusiona.",
        g8: "Fin de semana creativo a pleno rendimiento.",
        g9: "Hoy sin prisas. ¿Qué te despierta curiosidad?",
        g10: "El sábado es ideal para eso que venías dejando para después."
      },
      sunday: {
        g1: "¿Preparando la semana o simplemente explorando con calma?",
        g2: "Domingo tranquilo con una pizca de productividad.",
        g3: "Domingo: ideal para explorar ideas nuevas.",
        g4: "Programar un domingo sin presión tiene otro sabor.",
        g5: "Te espera un rato tranquilo de domingo.",
        g6: "Domingo: el día ideal para crear con calma.",
        g7: "Descansa y reflexiona, o programa sin freno. Tú decides.",
        g8: "Calma de domingo y buenas ideas: gran combinación.",
        g9: "Un domingo sin prisas es ideal para pensar en grande.",
        g10: "Sin apuro. Podemos empezar por algo pequeño."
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
    recentSubtitle: "Vos derniers espaces, immédiatement sous la main.",
    emptyTitle: "Rien pour l’instant.",
    emptyText: "Ouvrez un projet et cet espace rassemblera vos accès directs.",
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
      placeholder: "Décrivez ce qu’il faut créer, corriger ou expliquer"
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
        g3: "Aux premières lueurs : construisons quelque chose de calme et de soigné.",
        g4: "Avant que la boîte de réception ne déborde, place aux idées.",
        g5: "Matin frais, idées neuves.",
        g6: "Debout de bonne heure ? Profitons-en bien.",
        g7: "Le monde dort encore. Le moment idéal pour avancer au calme.",
        g8: "Avoir l’esprit clair le matin, c’est précieux.",
        g9: "Debout, on s’étire, et on livre.",
        g10: "Rien ne vaut un premier commit au lever du jour.",
        g11: "Un début en douceur pour une nouvelle journée.",
        g12: "Premières lueurs, première idée.",
        g13: "Respirez un instant. La journée vous appartient."
      },
      morning: {
        g1: "Bonjour ! Qu’allons-nous construire aujourd’hui ?",
        g2: "La journée commence à peine et tout reste ouvert.",
        g3: "Bel élan ce matin : profitons-en.",
        g4: "Ciel dégagé, esprit clair, code limpide.",
        g5: "Nouvelle journée, nouvelles fonctionnalités à imaginer.",
        g6: "Faisons de cette journée un moment aussi efficace qu’agréable.",
        g7: "Bonjour à vous et à votre base de code.",
        g8: "Bonjour ! C’est le moment de concrétiser vos idées.",
        g9: "Le soleil est levé, et nous voilà prêts.",
        g10: "Un nouveau départ vous attend.",
        g11: "La journée est encore longue. Par où commençons-nous ?",
        g12: "Café tout chaud, page blanche.",
        g13: "Faisons avancer la liste du jour, une chose après l’autre."
      },
      midday: {
        g1: "Petit point de mi-journée : toujours en forme ?",
        g2: "De retour de déjeuner. Continuons à livrer.",
        g3: "Déjà midi ? Le temps file quand on construit.",
        g4: "La moitié de la journée est passée, il reste encore plein de possibilités.",
        g5: "En plein cœur de la journée, au sommet de la concentration.",
        g6: "Midi, c’est le bon moment pour les grands chantiers.",
        g7: "Attaquons l’après-midi ensemble.",
        g8: "De retour du déjeuner ? Mettons cette énergie à profit.",
        g9: "Le soleil est au zénith, et l’élan aussi.",
        g10: "Le moment idéal pour avancer sans distraction.",
        g11: "Déjà la mi-journée. Comment ça se passe ?",
        g12: "C’est le bon moment pour s’attaquer au point délicat.",
        g13: "Prenez un instant pour souffler, puis reprenons."
      },
      afternoon: {
        g1: "Belle fin de journée en vue. Terminons quelque chose de bien.",
        g2: "En plein après-midi, le second souffle n’est jamais loin.",
        g3: "L’heure dorée pour du code aux petits oignons.",
        g4: "Il fait encore jour, il reste largement de quoi livrer.",
        g5: "Bon après-midi. Comment puis-je vous aider ?",
        g6: "Tirons le meilleur de cet après-midi.",
        g7: "L’après-midi réserve souvent les meilleures idées.",
        g8: "On lève le pied ? Ou on se lance dans un dernier sprint ?",
        g9: "Pause thé, session clavier.",
        g10: "La fin d’après-midi réserve souvent de belles trouvailles.",
        g11: "L’après-midi est idéal pour mener à bien ce que vous avez commencé.",
        g12: "Une chose à la fois. Quelle est la suite ?",
        g13: "Il reste largement le temps d’avancer sur l’essentiel."
      },
      evening: {
        g1: "Bonsoir ! Fin de journée tranquille ou nouveau départ ?",
        g2: "C’est parti pour la session du soir.",
        g3: "Les heures calmes sont les plus propices à la réflexion.",
        g4: "Coder au coucher du soleil a quelque chose de poétique.",
        g5: "Ambiance du soir : calme et efficace.",
        g6: "La journée s’apaise, mais les bonnes idées ne dorment jamais.",
        g7: "Tirons encore une belle avancée de cette journée.",
        g8: "Le soir, c’est l’heure où les projets perso prennent vie.",
        g9: "Lumière douce, éditeur ouvert, c’est parti.",
        g10: "Les meilleures fonctionnalités s’écrivent souvent après le dîner.",
        g11: "Une soirée calme laisse place aux bonnes idées.",
        g12: "La journée est faite. Envie d’explorer autre chose ?",
        g13: "Installez-vous tranquillement, la soirée est devant nous."
      },
      lateNight: {
        g1: "Place aux oiseaux de nuit.",
        g2: "Tard dans la nuit ? Le code ne regarde pas l’heure.",
        g3: "Veiller tard, avec élégance.",
        g4: "Quand le monde dort, les esprits créatifs veillent encore.",
        g5: "Le calme de la nuit aide à y voir plus clair.",
        g6: "Les étoiles sont sorties, et votre inspiration aussi.",
        g7: "Les longues nuits font naître de beaux projets.",
        g8: "Chut. Il n’y a plus que nous et le compilateur.",
        g9: "Coder la nuit est un art à part entière.",
        g10: "Même la lune salue votre persévérance.",
        g11: "Heures calmes, esprit clair.",
        g12: "Encore debout ? Faisons-en un bon moment.",
        g13: "Tout est silencieux. Profitons de ce calme."
      },
      deepNight: {
        g1: "Il est vraiment tard. Vous y tenez ? Alors allons-y.",
        g2: "Les heures les plus tardives inspirent le code le plus audacieux.",
        g3: "Au cœur de la nuit ? C’est à cette heure que naissent les légendes.",
        g4: "Les autres dorment, vous avancez.",
        g5: "La nuit est toujours plus sombre juste avant le déploiement.",
        g6: "Aucune réunion, aucune distraction, juste le bon rythme.",
        g7: "Encore debout à cette heure ? Ce doit être important. Allons-y.",
        g8: "Nuit très avancée. Je reste avec vous.",
        g9: "Le cœur de la nuit vous appartient.",
        g10: "Impossible de dormir ? Mettons ce moment à profit.",
        g11: "Calme, silence et concentration."
      },
      monday: {
        g1: "Lundi ! Nouvelle semaine, nouvel élan.",
        g2: "Nouvelle semaine, nouveaux objectifs.",
        g3: "Ce lundi ne nous résistera pas.",
        g4: "La semaine commence maintenant. Donnons le bon ton.",
        g5: "Motivation du lundi : vous êtes là, c’est déjà la moitié du chemin.",
        g6: "Premier jour de la semaine : le premier commit d’une belle série.",
        g7: "Le lundi est fait pour les beaux départs.",
        g8: "Rendons ce lundi aussi léger qu’un vendredi.",
        g9: "Nouvelle semaine, page blanche.",
        g10: "Commencez simplement, terminez en beauté."
      },
      friday: {
        g1: "Vendredi ! On livre et on profite du week-end.",
        g2: "Enfin vendredi : un dernier push avant le repos.",
        g3: "Règle du vendredi : livrer vite, sans rien casser.",
        g4: "Bientôt le week-end. Finissons cette semaine en beauté.",
        g5: "Déployer un vendredi ? Courageux. Chapeau.",
        g6: "Terminez la semaine sur une belle note.",
        g7: "Humeur du vendredi : optimiste et bien réveillé.",
        g8: "Bouclez tout tranquillement, vous avez bien mérité votre week-end.",
        g9: "La semaine touche à sa fin. Que reste-t-il à boucler ?",
        g10: "Terminez l’essentiel, puis profitez bien de votre week-end."
      },
      saturday: {
        g1: "Coder un samedi ? On voit que vous aimez vraiment ça.",
        g2: "Place aux envies du week-end, celles qui font plaisir.",
        g3: "Esprit du samedi : aucune échéance, juste l’envie.",
        g4: "Le week-end appartient aux projets perso.",
        g5: "Un samedi tranquille pour créer à votre rythme.",
        g6: "Pas de réunions, pas de sprints, juste le plaisir de construire.",
        g7: "Samedi : le jour où l’on construit ce dont on a vraiment envie.",
        g8: "Cap sur le week-end créatif.",
        g9: "Aucune urgence aujourd’hui. Qu’est-ce qui vous intrigue ?",
        g10: "Le samedi, on avance sur ce qu’on remettait à plus tard."
      },
      sunday: {
        g1: "On prépare la semaine ou on explore tranquillement ?",
        g2: "Un dimanche tranquille avec un soupçon d’élan.",
        g3: "Dimanche : parfait pour explorer de nouvelles idées.",
        g4: "Coder un dimanche sans pression a une tout autre saveur.",
        g5: "Un doux moment dominical vous attend.",
        g6: "Dimanche : la journée parfaite pour penser à tête reposée.",
        g7: "Soufflez un peu, ou codez à fond. À vous de choisir.",
        g8: "La sérénité du dimanche et une étincelle d’inspiration.",
        g9: "Un dimanche paisible se prête aux grandes idées.",
        g10: "Prenez votre temps. Commençons par quelque chose de simple."
      }
    }
  },
  "zh-Hans": {
    spaces: {
      code: {
        label: "代码",
        subtitle: "打开一个项目，一起推进开发。"
      },
      chat: {
        label: "聊天",
        subtitle: "随便问，无需打开项目。"
      },
      design: {
        label: "设计",
        subtitle: "网站、演示文稿和原型，附带实时预览。"
      }
    },
    recent: "最近",
    recentSubtitle: "最近用过的空间，一眼就能找到。",
    emptyTitle: "这里还没有内容。",
    emptyText: "打开一个项目，这里就会成为你顺手的快捷入口。",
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
      placeholder: "描述要构建、修复或讲解的内容"
    },
    greetingNamed: {
      morning: "早上好，{{name}}。",
      afternoon: "下午好，{{name}}。",
      evening: "晚上好，{{name}}。",
      night: "还没休息吗，{{name}}？"
    },
    greetings: {
      earlyMorning: {
        g1: "早起写代码，思路格外顺。",
        g2: "先来杯咖啡，灵感马上到。",
        g3: "趁着晨光正好，静下心来打磨点好东西。",
        g4: "趁消息还没涌进来，先专心做点自己的事。",
        g5: "清晨正好，思路也清新。",
        g6: "起得真早，趁这股劲儿开启今天吧。",
        g7: "四周还很安静，正是专心思考的好时光。",
        g8: "清晨头脑最清醒，效率事半功倍。",
        g9: "起床、伸个懒腰，准备上线。",
        g10: "迎着朝阳提交第一行代码，格外惬意。",
        g11: "从容开启崭新的一天。",
        g12: "晨光初现，灵光一闪。",
        g13: "深吸一口气，今天由你掌控。"
      },
      morning: {
        g1: "早上好！今天打算做点什么？",
        g2: "新的一天才刚开始，一切皆有可能。",
        g3: "趁着早上的好状态，顺势推进吧。",
        g4: "天清气爽，头脑清醒，代码干净。",
        g5: "新的一天，构思几个亮眼的新功能。",
        g6: "愿今天高效又愉快。",
        g7: "早安，祝你和你的代码库今天都顺顺利利。",
        g8: "早上好！把想法一步步落地吧。",
        g9: "太阳升起来了，新的一天开工。",
        g10: "崭新的一天正等着你。",
        g11: "今天时间还充裕，从哪儿开始？",
        g12: "一杯热咖啡，翻开新一页。",
        g13: "把今天的待办事项，一件件变成已完成。"
      },
      midday: {
        g1: "午间小歇——状态还在线吗？",
        g2: "午饭充好电，继续稳步上线。",
        g3: "转眼就中午了？沉浸写代码时时间过得真快。",
        g4: "一天才过半，精彩还在后头。",
        g5: "阳光正好，效率正当时。",
        g6: "午间精力足，正适合攻坚大难题。",
        g7: "下午我们一起稳步推进。",
        g8: "刚吃过午饭？把精力收回来继续干。",
        g9: "艳阳高照，干劲满满。",
        g10: "正是静下心来深度专注的好时候。",
        g11: "一天过半了，进展还顺利吗？",
        g12: "现在正适合攻克最棘手的部分。",
        g13: "先歇口气，回头接着来。"
      },
      afternoon: {
        g1: "午后时光，一起把这件事漂亮收尾。",
        g2: "午后略感疲惫？歇一歇，第二股劲儿很快上来。",
        g3: "黄金时段，写点优雅的好代码。",
        g4: "天还没黑，还来得及再发一版。",
        g5: "下午好，有什么可以帮你的？",
        g6: "好好把握这几个小时吧。",
        g7: "其实下午往往最容易冒出好点子。",
        g8: "准备收工，还是再冲一波迭代？",
        g9: "喝口下午茶，顺手敲几行代码。",
        g10: "临近傍晚，说不定灵感就来了。",
        g11: "下午正适合把开了头的事好好收尾。",
        g12: "一件一件来，下一项做什么？",
        g13: "时间还充裕，足够把一件要紧事办妥。"
      },
      evening: {
        g1: "晚上好！准备放松收尾，还是刚进入状态？",
        g2: "晚间编码时光，正式开启。",
        g3: "安静的夜晚，最适合静心创作。",
        g4: "伴着晚霞敲代码，别有一番意境。",
        g5: "晚间节奏：松弛又高效。",
        g6: "白天的喧嚣散去，好想法却正活跃。",
        g7: "趁今天还没结束，再漂亮完成一件事。",
        g8: "到了晚上，正是个人小项目大放异彩的时候。",
        g9: "亮起暖灯，打开编辑器，开工。",
        g10: "最棒的功能，往往都是晚饭后写出来的。",
        g11: "安静的夜晚，最容易冒出好点子。",
        g12: "忙完一天了，还有什么想随便聊聊或探索的吗？",
        g13: "放轻松坐下来，今晚时间还很充裕。"
      },
      lateNight: {
        g1: "夜猫子专场，正式开张。",
        g2: "这么晚还在写？代码可不挑时间。",
        g3: "夜深了，从容熬个安静的夜。",
        g4: "当世界沉睡，创造者的灵感正清醒。",
        g5: "深夜的安静，自带一种专注的力量。",
        g6: "夜色正好，灵感也跟着亮了起来。",
        g7: "多少了不起的作品，都是在深夜诞生的。",
        g8: "嘘，现在只剩我们和编译器还醒着。",
        g9: "深夜写代码，本身就是一门艺术。",
        g10: "连月亮都佩服你的这份投入。",
        g11: "夜深人静，头脑格外清醒。",
        g12: "还没睡？那我们好好利用这段时光。",
        g13: "四下寂静，正好安心做点事。"
      },
      deepNight: {
        g1: "已经很晚了，确定还要继续？那我陪你。",
        g2: "越到深夜，越容易写出大胆的妙代码。",
        g3: "凌晨还在奋战？传奇往往就在这时诞生。",
        g4: "别人都在梦乡里，你已经在行动。",
        g5: "上线前的黎明前夜，总是最静也最亮。",
        g6: "没有会议，没有打扰，纯粹的专注时光。",
        g7: "这么晚还没歇，一定很重要。我们一起搞定它。",
        g8: "夜深了，我一直都在。",
        g9: "凌晨的静谧时光，完全属于你。",
        g10: "睡不着？那就把这段时间好好用起来。",
        g11: "安静、沉静，最适合专注。"
      },
      monday: {
        g1: "周一好！新的一周，元气满满。",
        g2: "新的一周，迎接新的收获。",
        g3: "这个周一，我们轻松拿下。",
        g4: "新的一周开始了，先开个好头。",
        g5: "周一的小鼓励：能坐下来开始，就已经成功一半了。",
        g6: "新周第一天，先来本周的第一个 commit。",
        g7: "周一，最适合开启新的尝试。",
        g8: "把周一过出周五的好心情。",
        g9: "新的一周，崭新的一页。",
        g10: "从小处着手，稳稳收官。"
      },
      friday: {
        g1: "周五啦！顺利上线，安心过周末。",
        g2: "终于周五了，收工前再稳稳推一波。",
        g3: "周五准则：利落发布，零事故下班。",
        g4: "马上就周末了，漂亮收个尾吧。",
        g5: "周五敢部署上线？佩服这份底气。",
        g6: "给这一周画个漂亮的句号。",
        g7: "周五好心情：乐观在线，咖啡续满。",
        g8: "把收尾做好，这个周末是你应得的。",
        g9: "这周快收尾了，还剩什么要处理？",
        g10: "先忙完要紧事，再安心享受周末。"
      },
      saturday: {
        g1: "周六还在写代码？你是真爱这行。",
        g2: "周末时光，做点真正让自己开心的事。",
        g3: "周六氛围：没有截止日期，只有热爱。",
        g4: "周末，属于自己的个人小项目。",
        g5: "轻松自在的周六时光。",
        g6: "没有站会，没有排期，纯粹地写点喜欢的。",
        g7: "周六，专门留给你真正想做的东西。",
        g8: "周末折腾模式，全速开启。",
        g9: "今天不用赶，对什么感兴趣？",
        g10: "周六，正好用来处理那些一直想做却拖着的事。"
      },
      sunday: {
        g1: "是在准备下周，还是随手逛逛找点灵感？",
        g2: "慵懒的周日，配一点点恰到好处的充实。",
        g3: "周日，最适合慢慢探索新想法。",
        g4: "周日毫无压力地写代码，感觉就是不一样。",
        g5: "一段轻松惬意的周日时光。",
        g6: "周日，最适合静下心来好好构思。",
        g7: "放空充电，或者畅快写代码，全听你的。",
        g8: "周日的宁静，最容易撞出灵感的火花。",
        g9: "悠闲的周日，最适合酝酿大想法。",
        g10: "放轻松，我们先从小事开始就好。"
      }
    }
  },
  ja: {
    spaces: {
      code: {
        label: "コード",
        subtitle: "プロジェクトを開いて、一緒に開発を進めましょう。"
      },
      chat: {
        label: "チャット",
        subtitle: "プロジェクトなしで、何でも気軽に聞けます。"
      },
      design: {
        label: "デザイン",
        subtitle: "サイト、スライド、プロトタイプをライブプレビューで。"
      }
    },
    recent: "最近使った項目",
    recentSubtitle: "最近使ったスペースに、すぐ戻れます。",
    emptyTitle: "まだ何もありません。",
    emptyText: "プロジェクトをひとつ開くと、ここからすぐ再開できるようになります。",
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
      placeholder: "作りたいもの、直したいこと、知りたいことを入力"
    },
    greetingNamed: {
      morning: "おはようございます、{{name}} さん。",
      afternoon: "こんにちは、{{name}} さん。",
      evening: "こんばんは、{{name}} さん。",
      night: "遅くまでお疲れさまです、{{name}} さん。"
    },
    greetings: {
      earlyMorning: {
        g1: "早起きは三文の得、最高のコードの得。",
        g2: "まずはコーヒーを一杯。そこから始めましょう。",
        g3: "夜明けの静かな時間に、よいものをじっくり作りましょう。",
        g4: "受信箱が埋まる前に、自分の時間を進めましょう。",
        g5: "爽やかな朝に、新しいアイデアを。",
        g6: "早起きですね。いい一日のスタートにしましょう。",
        g7: "あたりはまだ静か。落ち着いて集中できる時間です。",
        g8: "朝の澄んだ頭ほど頼もしいものはありません。",
        g9: "起きて、伸びをして、リリースへ。",
        g10: "朝焼けを眺めながらのコミットは格別です。",
        g11: "新しい一日を、穏やかに始めましょう。",
        g12: "朝の光とともに、最初のひらめきを。",
        g13: "ひと息ついて。今日も自分のペースでいきましょう。"
      },
      morning: {
        g1: "おはようございます！今日は何を作りましょうか。",
        g2: "一日は始まったばかり。できることはたくさんあります。",
        g3: "朝のいい流れに乗っていきましょう。",
        g4: "澄んだ空、冴えた頭、きれいなコード。",
        g5: "新しい一日、新しい機能を形にしましょう。",
        g6: "今日を実り多く、楽しい一日にしましょう。",
        g7: "おはようございます。コードベースも準備万端ですね。",
        g8: "おはようございます！アイデアを形にしていきましょう。",
        g9: "太陽も昇りました。そろそろ始めましょうか。",
        g10: "まっさらな一日の始まりです。",
        g11: "一日はまだこれから。どこから始めましょうか。",
        g12: "淹れたてのコーヒー、まっさらなページ。",
        g13: "今日のやることを、ひとつずつ片付けましょう。"
      },
      midday: {
        g1: "お昼のひと息。ここまでの調子はいかがですか。",
        g2: "ランチで充電完了。午後のリリースへ進みましょう。",
        g3: "もうお昼ですか？開発に夢中だと早いですね。",
        g4: "一日の半分が過ぎました。まだまだこれからです。",
        g5: "日差しも高く、作業がはかどる時間です。",
        g6: "お昼は大きな課題に挑む絶好のタイミングです。",
        g7: "午後も一緒に進めていきましょう。",
        g8: "ランチの後ですね。ここからまた気持ちを切り替えていきましょう。",
        g9: "日も高くなり、いいリズムに乗れてきましたね。",
        g10: "腰を据えて集中するにはちょうどいい時間です。",
        g11: "一日の折り返しですね。進み具合はいかがですか。",
        g12: "難しいところに取りかかるなら、今がちょうどいい頃合いです。",
        g13: "ひと休みしてから、また続きを進めましょう。"
      },
      afternoon: {
        g1: "午後のひととき。納得のいく形に仕上げましょう。",
        g2: "午後のひと踏ん張り。もうひと伸びできますよ。",
        g3: "夕暮れのゴールデンアワーに、納得のいくコードを。",
        g4: "まだ明るいうちに、もう一押しリリースできますね。",
        g5: "こんにちは。午後は何をお手伝いしましょうか。",
        g6: "この午後の時間を大切に使いましょう。",
        g7: "実は午後がいちばんいい発想が浮かぶ時間かもしれません。",
        g8: "そろそろひと段落？それとも最後にもうひとスプリント？",
        g9: "お茶を片手に、コードを書き進めましょう。",
        g10: "夕方のひとときに、いいひらめきが生まれそうです。",
        g11: "午後は、始めたことを仕上げるのにぴったりの時間です。",
        g12: "ひとつずつ進めましょう。次は何に取りかかりますか。",
        g13: "まだまだ何かひとつ仕上げる時間はたっぷりあります。"
      },
      evening: {
        g1: "こんばんは。ゆっくり過ごしますか、それともこれからひと頑張りですか。",
        g2: "夜の作業タイム、スタートです。",
        g3: "静かな夜こそ、じっくり考えるのにぴったりです。",
        g4: "夕暮れのコーディングには、どこか心地よい余韻があります。",
        g5: "夜のモードは、くつろぎながらしっかり進めるスタイルで。",
        g6: "一日は落ち着いてきましたが、アイデアはまだ冴えていますね。",
        g7: "今日のうちに、もうひとつ気持ちよく片付けましょう。",
        g8: "夜になると、個人プロジェクトが俄然楽しくなりますね。",
        g9: "明かりを落として、エディタを開いて。さあ始めましょう。",
        g10: "名機能はたいてい夕食のあとに生まれるものです。",
        g11: "静かな夜は、いいアイデアが浮かびやすい時間です。",
        g12: "今日の用事はひと段落ですね。まだ気になることはありますか。",
        g13: "どうぞゆっくり。今夜はまだまだ時間があります。"
      },
      lateNight: {
        g1: "夜ふかしタイム、スタートです。",
        g2: "夜更けですね。コードは時間を気にしません。",
        g3: "静かな夜ふかしも、悪くありませんね。",
        g4: "みんなが眠る頃、作り手の発想は静かに広がります。",
        g5: "夜の静けさには、不思議な集中力があります。",
        g6: "星がきれいな時間ですね。発想も冴えてきそうです。",
        g7: "長い夜にこそ、心に残るものが生まれます。",
        g8: "しーっ。今起きているのは、私たちとコンパイラだけです。",
        g9: "深夜のコーディングには、独特の美学がありますね。",
        g10: "夜空の月も、その頑張りを見守っています。",
        g11: "静かな時間、澄んだ頭。",
        g12: "まだ起きていますか。いい時間にしましょう。",
        g13: "まわりもすっかり静かですね。この時間を大切に使いましょう。"
      },
      deepNight: {
        g1: "ずいぶん遅い時間ですね。続けますか？では、ご一緒に。",
        g2: "深い夜ほど、大胆なコードが生まれるものです。",
        g3: "真夜中ですね。伝説はたいていこの時間に生まれます。",
        g4: "みんなが夢の中にある間に、着々と進んでいますね。",
        g5: "デプロイ直前の夜がいちばん暗いものです。",
        g6: "会議も通知もない時間。思う存分、集中できますね。",
        g7: "こんな時間まで起きているなんて、きっと大切なことですね。しっかり進めましょう。",
        g8: "すっかり深夜ですね。お付き合いしますよ。",
        g9: "深夜のひとときは、誰にも邪魔されない時間です。",
        g10: "眠れませんか？この時間をうまく使いましょう。",
        g11: "静かで、暗くて、集中できる時間です。"
      },
      monday: {
        g1: "月曜日ですね。気持ちを新たに始めましょう。",
        g2: "新しい一週間、いい成果を積み重ねましょう。",
        g3: "月曜日も、軽やかに乗り切りましょう。",
        g4: "一週間の始まりです。いいペースを作っていきましょう。",
        g5: "月曜日は、まずは一歩踏み出せただけで上出来です。",
        g6: "週の始まり。今週最初のコミットからいきましょう。",
        g7: "月曜日は、新しい一歩を踏み出すのにぴったりです。",
        g8: "この月曜日を、金曜日のような軽やかな気分で。",
        g9: "新しい週、まっさらなページから。",
        g10: "小さく始めて、しっかり仕上げましょう。"
      },
      friday: {
        g1: "金曜日！仕上げてリリースしたら、週末を楽しみましょう。",
        g2: "やっと金曜日。休む前にもうひとプッシュ。",
        g3: "金曜の鉄則：素早くリリース、でも何も壊さない。",
        g4: "もうすぐ週末。気持ちよく一週間を締めくくりましょう。",
        g5: "金曜日のデプロイですか？度胸がありますね、応援します。",
        g6: "気持ちよく一週間を締めくくりましょう。",
        g7: "金曜日の気分は、前向きに、コーヒー片手に。",
        g8: "きれいに片付けて、思いきり週末を楽しみましょう。",
        g9: "今週もあと少し。やり残していることはありますか。",
        g10: "大事なことを片付けて、よい週末を迎えましょう。"
      },
      saturday: {
        g1: "土曜日にコーディングですか。本当に好きなんですね。",
        g2: "週末ならではの、楽しいことに取り組みましょう。",
        g3: "土曜日は締め切りを忘れて、好きなペースで。",
        g4: "週末は、自分のサイドプロジェクトを進める時間です。",
        g5: "気楽に楽しむ土曜日のひととき。",
        g6: "朝会もスプリントもなし。思うままに作れますね。",
        g7: "土曜日は、本当に作りたいものに向き合える日です。",
        g8: "週末の創作エンジン、全開ですね。",
        g9: "今日は急ぐ必要はありません。何か気になることはありますか。",
        g10: "土曜日は、後回しにしていたことに向き合うのにちょうどいい日です。"
      },
      sunday: {
        g1: "明日の準備ですか？それとも気ままに試してみますか？",
        g2: "のんびりした日曜日に、ほんの少しだけ前進を。",
        g3: "日曜日は、新しいアイデアを気ままに探るのにぴったりです。",
        g4: "休日のリラックスしたコーディングは、ひと味違いますね。",
        g5: "穏やかな日曜日のひとときを。",
        g6: "日曜日は、じっくり考えを深めるのにちょうどいい日です。",
        g7: "ゆっくり充電するもよし、思いきりコードを書くもよし。気分次第ですね。",
        g8: "日曜日の穏やかさと、ふと湧くひらめきと。",
        g9: "のんびりした日曜日は、大きなアイデアを温めるのにぴったりです。",
        g10: "気楽にいきましょう。まずは小さなことから。"
      }
    }
  }
};
