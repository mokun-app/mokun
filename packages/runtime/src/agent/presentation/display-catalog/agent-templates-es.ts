import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "es". */
export const AGENT_TEMPLATE_TEXT_ES: AgentTemplateText = {
  "morning-briefing": {
    title: "Resumen matutino",
    description: "Cada mañana laborable, un resumen breve de lo que importa hoy.",
    instruction:
      "Prepara un resumen breve para hoy. Busca en la web novedades sobre los temas que sigo, enumera las tareas abiertas de mis notas y mantén todo en una sola pantalla. Empieza por lo más importante."
  },
  "weekly-review": {
    title: "Borrador de revisión semanal",
    description: "El viernes por la tarde: un borrador de lo hecho y lo que sigue.",
    instruction:
      "Revisa los archivos y las notas que cambiaron esta semana y redacta una revisión semanal: lo que se hizo, lo que sigue abierto y tres prioridades para la próxima semana. Sé objetivo y no pases de una página."
  },
  "page-watcher": {
    title: "Vigilante de páginas",
    description: "Revisa una página web cada pocas horas y avisa solo si algo cambió.",
    instruction:
      "Abre la página indicada abajo y compárala con lo que viste en la revisión anterior de este chat. Informa solo de lo que cambió, por ejemplo un precio nuevo, una entrada nueva o una fecha distinta. Dirección de la página: (escríbela aquí)"
  },
  "subscription-check": {
    title: "Revisión de suscripciones",
    description: "El día 1 de cada mes: qué pagos recurrentes aparecen en tus documentos.",
    instruction:
      "Revisa los extractos bancarios y las facturas de este proyecto y enumera cada pago recurrente: nombre, importe y periodicidad. Señala lo que sea nuevo o más caro que el mes pasado."
  },
  flashcards: {
    title: "Tarjetas de estudio desde notas",
    description:
      "Las notas nuevas o modificadas de una carpeta se convierten en tarjetas de pregunta y respuesta.",
    instruction:
      "Lee las notas nuevas indicadas abajo y crea tarjetas de estudio: una pregunta y una respuesta corta por tarjeta, en un archivo Markdown con el nombre de la nota en la carpeta de biblioteca del proyecto (library/). Omite lo que sea solo una lista de enlaces."
  },
  "overnight-research": {
    title: "Investigación nocturna",
    description: "Investiga un tema mientras duermes y deja un resumen listo por la mañana.",
    instruction:
      "Investiga a fondo el tema indicado abajo con búsquedas en la web, compara al menos tres fuentes independientes y redacta un resumen con la lista de fuentes. Marca con claridad lo que sea incierto. Tema: (escríbelo aquí)"
  },
  "disk-backup-check": {
    title: "Revisión de disco y copia de seguridad",
    description: "A diario: avisa si queda poco espacio o la última copia es antigua.",
    instruction:
      "Comprueba con df el espacio libre del disco principal y, si mis notas nombran una carpeta de copias de seguridad, la antigüedad de su archivo más reciente. Avisa solo si queda menos del 15 % libre o la copia más reciente tiene más de siete días."
  },
  "invoice-sorter": {
    title: "Clasificador de facturas",
    description:
      "PDF nuevos en una carpeta: las facturas se anotan en una nota, lo demás se deja como está.",
    instruction:
      "Mira cada PDF nuevo indicado abajo. Si es una factura, añade una línea a una nota «Facturas» en la carpeta de biblioteca del proyecto (library/): fecha, proveedor, importe y nombre del archivo. No renombres ni muevas ningún archivo, deja los demás donde están y no los menciones."
  },
  "scan-to-archive": {
    title: "Del escaneo al archivo con búsqueda",
    description:
      "Los escaneos nuevos se leen con reconocimiento de texto y se guardan como notas con búsqueda.",
    instruction:
      "Lee cada escaneo nuevo indicado abajo con workspace_read, que reconoce el texto de un escaneo. Guarda su texto como nota Markdown en una carpeta «Archivo» dentro de la carpeta de biblioteca del proyecto (library/Archivo/), con un nombre según su contenido (fecha, remitente, asunto). No muevas ni renombres el escaneo. Enumera en una línea cada cosa que guardes."
  },
  "voice-memo-tasks": {
    title: "De nota de voz a tareas",
    description: "Las notas de voz nuevas se transcriben y se convierten en una lista de tareas.",
    instruction:
      "Lee cada nota de voz nueva indicada abajo con workspace_read, que transcribe el audio, y extrae todas las tareas y compromisos. Escríbelos como lista de comprobación con la fecha de la nota y conserva mis propias palabras siempre que puedas."
  },
  "error-screenshot": {
    title: "De captura de error a diagnóstico",
    description:
      "Una captura nueva con un error recibe su causa probable y una solución para probar.",
    instruction:
      "Mira cada captura nueva indicada abajo. Si muestra un mensaje de error, léelo, nombra la causa más probable y sugiere la primera solución que probar. Si muestra otra cosa, no la menciones."
  },
  "contract-deadlines": {
    title: "Plazos de contratos",
    description:
      "Los contratos nuevos se revisan en busca de preavisos, renovaciones y fechas límite.",
    instruction:
      "Lee cada contrato nuevo indicado abajo y extrae las partes, la fecha de inicio, el preaviso, las renovaciones automáticas y todos los plazos. Añade las fechas a una lista de plazos en la carpeta de biblioteca del proyecto (library/) y destaca lo que venza en los próximos 60 días."
  },
  "photo-renamer": {
    title: "Lista de nombres para fotos",
    description:
      "Para las fotos exportadas nuevas se propone un nombre con la fecha; los archivos se quedan donde están.",
    instruction:
      "Para cada foto nueva indicada abajo, averigua su fecha y hora de captura y propón un nombre con el formato año-mes-día_hora-minuto y la extensión original. Añade los pares de nombre antiguo y nuevo a una lista «Fotos» en la carpeta de biblioteca del proyecto (library/). No renombres ni muevas ninguna foto."
  },
  textprofi: {
    title: "Corrector de estilo",
    description: "Pule cualquier texto que le des: más claro, más corto, con tu mismo tono.",
    instruction:
      "Mejora el texto que te doy. Corrige ortografía y gramática, hazlo más claro y más corto, y conserva mi tono y el idioma en que está escrito. Devuelve solo el texto mejorado y, después, una lista breve de lo que cambiaste."
  },
  translator: {
    title: "Traductor con glosario",
    description: "Traduce texto y respeta tus propios términos de un archivo de glosario.",
    instruction:
      "Traduce el texto que te doy al idioma que te pida. Si el proyecto tiene un archivo llamado glossary.md, usa sus términos tal como aparecen. Deja sin cambios los nombres, los números y el formato, e indica los términos de los que no estuvieras seguro."
  },
  "meeting-notes": {
    title: "Notas de reunión a tareas y seguimiento",
    description:
      "Convierte notas de reunión sin pulir en decisiones, tareas con responsable y un borrador de correo de seguimiento.",
    instruction:
      "Convierte las notas de reunión que te doy en tres partes: decisiones, tareas con responsable y fecha límite, y un borrador breve de correo de seguimiento para los asistentes. Marca lo poco claro como pregunta en lugar de adivinar."
  },
  "code-reviewer": {
    title: "Revisor de código",
    description: "Revisa tus últimos cambios en busca de errores, riesgos y pruebas que faltan.",
    instruction:
      "Revisa con git diff los cambios sin confirmar del proyecto. Busca errores, supuestos arriesgados, manejo de errores ausente y pruebas que faltan. Enumera los hallazgos por gravedad con archivo y línea, y di con claridad cuándo no encuentres nada."
  },
  "reply-draft": {
    title: "Borrador de respuesta",
    description: "Pega un mensaje y recibe una respuesta lista para enviar con tu tono.",
    instruction:
      "Escribe una respuesta al mensaje que pego. Ajústate al tono del mensaje y a mi estilo habitual, responde todas las preguntas que contenga y sé breve. Si necesitas una decisión mía, ponla en una sola frase al final."
  },
  "reminder-summary": {
    title: "Recordatorio con resumen",
    description:
      "Una sola vez, a la hora que elijas: te lo recuerda y resume lo que necesitas saber.",
    instruction:
      "Recuérdame el tema indicado abajo a la hora programada. Resume en cinco líneas lo que necesito saber, con las notas del proyecto y, si hace falta, una búsqueda en la web, y nombra la siguiente acción. Tema: (escríbelo aquí)"
  }
};
